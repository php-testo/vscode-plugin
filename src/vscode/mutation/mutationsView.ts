import * as path from 'node:path';
import * as vscode from 'vscode';
import { normalizePath } from '../../testo/locationHint';
import { changedFiles } from '../../testo/infection/changed';
import type { Parser } from 'web-tree-sitter';
import type { Mutant } from '../../testo/infection/model';
import { mutantLine } from '../../testo/infection/mutantLine';
import { CoveringTestIndex, killingTests, sourceCoverageXml } from '../../testo/infection/mutantTests';
import { isUnder } from '../../testo/infection/runFiles';
import { ShownRunFiles } from '../../testo/infection/shownRunFiles';
import { isRunning, statusIcon, viewMessage, type ShownMutationRun } from '../../testo/infection/shownRun';
import { isUnfinished, mutantParent, mutationChildren, mutationRoots, rowId, type MutationGrouping, type MutationViewOptions, type MutationViewRow } from '../../testo/infection/view';
import { mutantTooltip, type MutantTests } from '../../testo/infection/viewText';
import type { RerunState } from '../../testo/infection/activeReruns';
import type { MutantContext } from '../../testo/infection/apply';
import { isSetupRow, type MutationSetup, type SetupTreeRow } from './mutationSetup';
import { ROW_CLICK_COMMAND } from './mutationOpeners';

export const MUTATIONS_VIEW_ID = 'testo.mutations';

const GROUPING_KEY = 'testo.mutations.grouping';
const PINNED_KEY = 'testo.mutations.pinned';
const CHANGED_DELAY_MS = 300;

/** A row of the view: of the shown run, or of the setup list while no run is shown (spec S13, criterion 12). */
export type MutationsTreeRow = MutationViewRow | SetupTreeRow;

/** The «Mutations» view (spec S9, criteria 13–17): a thin adapter over `view.ts` and `viewText.ts`. */
export class MutationsView implements vscode.TreeDataProvider<MutationsTreeRow>, vscode.Disposable {
  private readonly changedTree = new vscode.EventEmitter<undefined>();
  readonly onDidChangeTreeData = this.changedTree.event;
  private readonly changedPins = new vscode.EventEmitter<undefined>();
  /** Fires when a run is pinned or unpinned, or loses its pin with its Testo run. */
  readonly onDidChangePins = this.changedPins.event;
  private readonly changedSelection = new vscode.EventEmitter<undefined>();
  /** Fires when the rows selected in the view change, by mouse or keyboard (spec S18, criterion 2). */
  readonly onDidChangeSelection = this.changedSelection.event;
  private shownRun: ShownMutationRun | undefined;
  /** The covering tests of the shown run's source process, read once per run (criterion 16). */
  private coveringIndex: { readonly dir: string; readonly index: CoveringTestIndex } | undefined;
  private grouping: MutationGrouping;
  private escapedOnly = false;
  private hiddenMutators = new Set<string>();
  private changed = new Set<string>();
  /** The run's files: paths, bytes and row contexts, kept between refreshes (#575). */
  private readonly files: ShownRunFiles;
  private view: vscode.TreeView<MutationsTreeRow> | undefined;
  /** The setup list shown in place of a run (spec S13, criterion 12). */
  setup: MutationSetup | undefined;
  private changedTimer: NodeJS.Timeout | undefined;
  private readonly subscriptions: { dispose(): void }[] = [this.changedTree, this.changedPins, this.changedSelection];

  constructor(
    private readonly state: vscode.Memento,
    /** The status SVGs of the panel, which the rows share: `media/panel/icons`. */
    private readonly iconRoot: vscode.Uri,
    /** The workspace folders: the only places a run's files are read or opened from. */
    roots: () => readonly string[],
    private readonly now: () => number = Date.now,
  ) {
    this.files = new ShownRunFiles({ roots, openText: openDocumentText });
    const stored = state.get<unknown>(GROUPING_KEY);
    this.grouping = stored === 'mutator' || stored === 'status' ? stored : 'file';
  }

  /** Creates the tree view and follows the editor for the changed flag (criterion 17). */
  register(): { dispose(): void }[] {
    this.view = vscode.window.createTreeView(MUTATIONS_VIEW_ID, { treeDataProvider: this, showCollapseAll: true, canSelectMany: true });
    // Only the run's own files: an output channel streaming into a document would keep the check from firing.
    const later = (document: vscode.TextDocument): void => {
      if (document.uri.scheme === 'file' && this.isRunFile(document.uri.fsPath)) {
        this.checkChangedLater();
      }
    };
    // Edits made outside the editor too, such as a git checkout (#556 point 4).
    const watcher = vscode.workspace.createFileSystemWatcher('**/*.php');
    const onDisk = (uri: vscode.Uri): void => {
      if (this.isRunFile(uri.fsPath)) {
        this.checkChangedLater();
      }
    };
    this.subscriptions.push(
      this.view,
      this.view.onDidChangeVisibility(() => { this.visibilityChanged(); }),
      this.view.onDidChangeSelection(() => { this.changedSelection.fire(undefined); }),
      watcher,
      watcher.onDidChange(onDisk),
      watcher.onDidCreate(onDisk),
      watcher.onDidDelete(onDisk),
      vscode.workspace.onDidChangeTextDocument((event) => { later(event.document); }),
      vscode.workspace.onDidSaveTextDocument(later),
      vscode.workspace.onDidCloseTextDocument(later),
      // Another set of folders changes which of the run's files can be read and opened (#578).
      vscode.workspace.onDidChangeWorkspaceFolders(() => { this.checkChanged(); }),
    );
    this.updateContext();
    return this.subscriptions;
  }

  get shown(): ShownMutationRun | undefined {
    return this.shownRun;
  }

  get options(): MutationViewOptions {
    return {
      grouping: this.grouping,
      escapedOnly: this.escapedOnly,
      hiddenMutators: this.hiddenMutators,
      changed: this.changed,
      applied: this.files.appliedMutants(),
      rerunning: this.rerunState(this.shownRun?.dir).marks,
      running: isRunning(this.shownRun),
      lineOf: (mutant) => mutantLine(mutant, this.savedContent(mutant.file)),
    };
  }

  /** Parses a mutated file to tell a statement already ignored, which offers no Ignore (#564). */
  set parser(parser: Parser | undefined) {
    this.files.parser = parser;
  }

  /** The rerun of the kept run in a folder: Stop in place of Rerun, and the mutants it runs (criterion 18). */
  rerunState: (dir: string | undefined) => RerunState = () => ({ rerunning: false, marks: new Set() });

  /** The view was opened or closed on screen. */
  visibilityChanged: () => void = () => undefined;

  /** Shows [run] in place of the run shown (criterion 15). */
  show(run: ShownMutationRun): void {
    this.shownRun = run;
    this.hiddenMutators = new Set();
    this.files.show(run);
    this.checkChanged();
  }

  /** The host paths of the shown run grew: reads its files again, then redraws it. */
  pathsChanged(): void {
    this.files.reread();
    this.refresh();
  }

  /** The shown run changed: redraws it. */
  refresh(): void {
    this.files.refresh();
    this.changedTree.fire(undefined);
    if (this.view !== undefined) {
      this.view.message = this.message() ?? '';
    }
    this.updateContext();
  }

  setGrouping(grouping: MutationGrouping): void {
    this.grouping = grouping;
    void this.state.update(GROUPING_KEY, grouping);
    this.refresh();
  }

  setEscapedOnly(on: boolean): void {
    this.escapedOnly = on;
    this.refresh();
  }

  setHiddenMutators(hidden: ReadonlySet<string>): void {
    this.hiddenMutators = new Set(hidden);
    this.refresh();
  }

  /** The Testo run in [runFolder] was deleted: its shown mutation run and its pins go (#556). */
  runRemoved(runFolder: string): void {
    const pinned = this.pinned();
    const kept = [...pinned].filter((dir) => !isUnder(dir, runFolder));
    if (kept.length !== pinned.size) {
      void this.state.update(PINNED_KEY, kept).then(() => { this.updateContext(); this.changedPins.fire(undefined); });
    }
    if (this.shownRun !== undefined && isUnder(this.shownRun.dir, runFolder)) {
      this.showSetup();
    }
  }

  /** Leaves the shown run for the setup list (spec S13, criterion 14). */
  showSetup(): void {
    if (this.shownRun === undefined) {
      return;
    }
    this.shownRun = undefined;
    this.files.show(undefined);
    this.changed = new Set();
    this.refresh();
  }

  /** The rows selected in the view. */
  get selection(): readonly MutationsTreeRow[] {
    return this.view?.selection ?? [];
  }

  /** The context value of [mutant]'s row: whether its file lets it be applied or reverted (criterion 20). */
  contextOf(mutant: Mutant): MutantContext {
    return this.files.mutantContexts().get(mutant.nodeId) ?? 'testoMutant';
  }

  /** Whether the view is open on screen. */
  get visible(): boolean {
    return this.view?.visible ?? false;
  }

  pinned(): Set<string> {
    const stored = this.state.get<unknown>(PINNED_KEY);
    return new Set(Array.isArray(stored) ? stored.filter((each): each is string => typeof each === 'string') : []);
  }

  /** Pins or unpins the run in [dir], the shown one by default (criterion 15). */
  setPinned(on: boolean, dir: string | undefined = this.shownRun?.dir): void {
    if (dir === undefined) {
      return;
    }
    const pinned = this.pinned();
    if (on) {
      pinned.add(dir);
    } else {
      pinned.delete(dir);
    }
    void this.state.update(PINNED_KEY, [...pinned]).then(() => { this.updateContext(); this.changedPins.fire(undefined); });
  }

  getTreeItem(row: MutationsTreeRow): vscode.TreeItem {
    if (isSetupRow(row)) {
      return this.setup?.treeItem(row) ?? new vscode.TreeItem('');
    }
    const collapsible = row.kind === 'mutant' ? vscode.TreeItemCollapsibleState.None : vscode.TreeItemCollapsibleState.Expanded;
    const item = new vscode.TreeItem(row.label, collapsible);
    item.id = rowId(row);
    item.description = row.description.join('  ·  ');
    item.iconPath = this.icon(row);
    if (row.kind === 'file') {
      const local = this.localPath(row.file.path);
      if (local !== undefined) {
        item.resourceUri = vscode.Uri.file(local);
      }
      item.contextValue = 'testoMutationFile';
    } else if (row.kind === 'group') {
      item.contextValue = 'testoMutationGroup';
    } else {
      item.contextValue = this.contextOf(row.mutant);
      item.tooltip = this.tooltip(row.mutant);
      item.command = { command: ROW_CLICK_COMMAND, title: 'Select', arguments: [row] };
    }
    return item;
  }

  getChildren(row?: MutationsTreeRow): MutationsTreeRow[] {
    if (this.shownRun === undefined) {
      return row === undefined || isSetupRow(row) ? this.setup?.rows(row) ?? [] : [];
    }
    return row === undefined || !isSetupRow(row) ? this.runRows(row) : [];
  }

  /** The rows of the shown run under [row]; none while no run is shown. */
  runRows(row?: MutationViewRow): MutationViewRow[] {
    const shown = this.shownRun;
    if (shown === undefined) {
      return [];
    }
    return row === undefined ? mutationRoots(shown.run, this.options) : mutationChildren(shown.run, row, this.options);
  }

  getParent(row: MutationsTreeRow): MutationsTreeRow | undefined {
    const shown = this.shownRun;
    return shown === undefined || isSetupRow(row) || row.kind !== 'mutant' ? undefined : mutantParent(shown.run, row.mutant, this.options);
  }

  /** Selects [mutant]'s row and focuses the view (criterion 24); false while a filter hides it. */
  async reveal(mutant: Mutant): Promise<boolean> {
    const shown = this.shownRun;
    const options = this.options;
    const row = shown === undefined ? undefined : mutationRoots(shown.run, options).flatMap((root) => mutationChildren(shown.run, root, options)).find((each) => each.kind === 'mutant' && each.mutant === mutant);
    if (this.view === undefined || row === undefined) {
      return false;
    }
    await this.view.reveal(row, { select: true, focus: true });
    return true;
  }

  dispose(): void {
    clearTimeout(this.changedTimer);
    for (const each of this.subscriptions) {
      each.dispose();
    }
  }

  /** The view message (criteria 9, 12, 14). */
  message(): string | undefined {
    return this.shownRun === undefined ? undefined : viewMessage(this.shownRun, this.now());
  }

  private covering(): CoveringTestIndex {
    const dir = this.shownRun?.dir ?? '';
    if (this.coveringIndex?.dir !== dir) {
      this.coveringIndex = { dir, index: new CoveringTestIndex(sourceCoverageXml(dir)) };
    }
    return this.coveringIndex.index;
  }

  private tooltip(mutant: Mutant): string {
    const line = mutantLine(mutant, this.savedContent(mutant.file));
    return mutantTooltip(mutant, {
      fileName: this.fileName(mutant.file),
      ...(line === undefined ? {} : { line }),
      applied: this.files.appliedMutants().has(mutant.nodeId),
      changed: this.changed.has(mutant.file),
      tests: this.testsOf(mutant),
      unfinished: isUnfinished(mutant, this.options),
    });
  }

  /** The tests that killed [mutant] and those that ran over its lines (criteria 16, 22). */
  testsOf(mutant: Mutant): MutantTests {
    return { killing: killingTests(mutant.output), covering: mutant.lines === undefined ? [] : this.covering().covering(mutant.file, mutant.lines) };
  }

  private icon(row: MutationViewRow): vscode.ThemeIcon | { readonly light: vscode.Uri; readonly dark: vscode.Uri } {
    if (row.icon === 'running') {
      return new vscode.ThemeIcon('loading~spin');
    }
    if (row.icon === 'file') {
      return vscode.ThemeIcon.File;
    }
    if (row.icon === 'mutator') {
      return new vscode.ThemeIcon('symbol-function');
    }
    const name = statusIcon(row.icon);
    return { light: vscode.Uri.joinPath(this.iconRoot, `${name}.svg`), dark: vscode.Uri.joinPath(this.iconRoot, `${name}_dark.svg`) };
  }

  /** The host path of the run's [file] to read or open; undefined outside the workspace folders (an imported run). */
  localPath(file: string): string | undefined {
    return this.files.localPath(file);
  }

  fileName(file: string): string {
    return path.basename(this.localPath(file) ?? file.replace(/\\/g, '/'));
  }

  private isRunFile(fsPath: string): boolean {
    return this.files.isRunFile(fsPath);
  }

  /** The text of a mutated file as the editor holds it, or as saved when it is not open (criterion 20). */
  currentText(file: string): string | undefined {
    return this.files.currentText(file);
  }

  /** Whether the run's [file] changed since the mutation run (criterion 17). */
  isChanged(file: string): boolean {
    return this.changed.has(file);
  }

  /** The bytes of a mutated file as saved, read once per shown run and change check. */
  savedContent(file: string): Buffer | undefined {
    return this.files.savedContent(file);
  }

  private checkChangedLater(): void {
    clearTimeout(this.changedTimer);
    this.changedTimer = setTimeout(() => { this.checkChanged(); }, CHANGED_DELAY_MS);
  }

  private checkChanged(): void {
    const shown = this.shownRun;
    this.files.reread();
    if (shown !== undefined) {
      const files = shown.run.files.map((file) => file.path);
      const unsaved = new Set(vscode.workspace.textDocuments.filter((document) => document.isDirty).map((document) => document.uri.fsPath));
      this.changed = changedFiles({
        localPaths: new Map(files.map((file) => [file, this.localPath(file)])),
        fingerprints: shown.fingerprints,
        unsaved,
      });
    }
    this.refresh();
  }

  private updateContext(): void {
    const shown = this.shownRun;
    void vscode.commands.executeCommand('setContext', 'testo.mutations.shown', shown !== undefined);
    void vscode.commands.executeCommand('setContext', 'testo.mutations.running', shown?.stop !== undefined);
    void vscode.commands.executeCommand('setContext', 'testo.mutations.hasEscaped', shown?.run.mutants.some((mutant) => mutant.status === 'escaped') === true);
    void vscode.commands.executeCommand('setContext', 'testo.mutations.rerunning', this.rerunState(shown?.dir).rerunning);
    void vscode.commands.executeCommand('setContext', 'testo.mutations.grouping', this.grouping);
    void vscode.commands.executeCommand('setContext', 'testo.mutations.escapedOnly', this.escapedOnly);
    void vscode.commands.executeCommand('setContext', 'testo.mutations.pinned', shown !== undefined && this.pinned().has(shown.dir));
  }
}

/** The text of the open document at the host path [local], normalised as {@link ShownRunFiles} gives it. */
function openDocumentText(local: string): string | undefined {
  return vscode.workspace.textDocuments.find((document) => document.uri.scheme === 'file' && normalizePath(document.uri.fsPath) === local)?.getText();
}
