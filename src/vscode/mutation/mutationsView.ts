import * as path from 'node:path';
import * as vscode from 'vscode';
import { normalizePath } from '../../testo/locationHint';
import { changedFiles } from '../../testo/infection/changed';
import { mutantContexts, type MutantContext } from '../../testo/infection/apply';
import { mutantDiff } from '../../testo/infection/diff';
import type { Mutant } from '../../testo/infection/model';
import { mutantLine } from '../../testo/infection/mutantLine';
import { CoveringTestIndex, killingTests, sourceCoverageXml } from '../../testo/infection/mutantTests';
import { isUnder, readRunFile, runFilePath } from '../../testo/infection/runFiles';
import { isRunning, statusIcon, viewMessage, type ShownMutationRun } from '../../testo/infection/shownRun';
import { mutationChildren, mutationRoots, type MutationGrouping, type MutationViewOptions, type MutationViewRow } from '../../testo/infection/view';
import { mutantTooltip, type MutantTests } from '../../testo/infection/viewText';
import type { RerunState } from '../../testo/infection/activeReruns';
import type { MutationDocuments } from './mutationDocuments';

export const MUTATIONS_VIEW_ID = 'testo.mutations';

const GROUPING_KEY = 'testo.mutations.grouping';
const PINNED_KEY = 'testo.mutations.pinned';
const CHANGED_DELAY_MS = 300;

/** The «Mutations» view (spec S9, criteria 13–17): a thin adapter over `view.ts` and `viewText.ts`. */
export class MutationsView implements vscode.TreeDataProvider<MutationViewRow>, vscode.Disposable {
  private readonly changedTree = new vscode.EventEmitter<undefined>();
  readonly onDidChangeTreeData = this.changedTree.event;
  private shownRun: ShownMutationRun | undefined;
  /** The covering tests of the shown run's source process, read once per run (criterion 16). */
  private coveringIndex: { readonly dir: string; readonly index: CoveringTestIndex } | undefined;
  private grouping: MutationGrouping;
  private escapedOnly = false;
  private hiddenMutators = new Set<string>();
  private changed = new Set<string>();
  private readonly contents = new Map<string, Buffer | undefined>();
  /** The context value of each mutant row by node id, worked out once per refresh (#508 review, blocking 2). */
  private contexts: ReadonlyMap<string, MutantContext> | undefined;
  private applied: ReadonlySet<string> | undefined;
  private view: vscode.TreeView<MutationViewRow> | undefined;
  private changedTimer: NodeJS.Timeout | undefined;
  private readonly subscriptions: { dispose(): void }[] = [this.changedTree];

  constructor(
    private readonly state: vscode.Memento,
    private readonly documents: MutationDocuments,
    /** The status SVGs of the panel, which the rows share: `media/panel/icons`. */
    private readonly iconRoot: vscode.Uri,
    /** The workspace folders: the only places a run's files are read or opened from. */
    private readonly roots: () => readonly string[],
    private readonly now: () => number = Date.now,
  ) {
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
      watcher,
      watcher.onDidChange(onDisk),
      watcher.onDidCreate(onDisk),
      watcher.onDidDelete(onDisk),
      vscode.workspace.onDidChangeTextDocument((event) => { later(event.document); }),
      vscode.workspace.onDidSaveTextDocument(later),
      vscode.workspace.onDidCloseTextDocument(later),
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
      applied: this.appliedMutants(),
      rerunning: this.rerunState(this.shownRun?.dir).marks,
      running: isRunning(this.shownRun),
      lineOf: (mutant) => mutantLine(mutant, this.content(mutant.file)),
    };
  }

  /** The rerun of the kept run in a folder: Stop in place of Rerun, and the mutants it runs (criterion 18). */
  rerunState: (dir: string | undefined) => RerunState = () => ({ rerunning: false, marks: new Set() });

  /** Shows [run] in place of the run shown (criterion 15). */
  show(run: ShownMutationRun): void {
    this.shownRun = run;
    this.hiddenMutators = new Set();
    this.contents.clear();
    this.checkChanged();
  }

  /** The host paths of the shown run grew: reads its files again, then redraws it. */
  pathsChanged(): void {
    this.contents.clear();
    this.refresh();
  }

  /** The shown run changed: redraws it. */
  refresh(): void {
    this.contexts = undefined;
    this.applied = undefined;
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
      void this.state.update(PINNED_KEY, kept).then(() => { this.updateContext(); });
    }
    if (this.shownRun !== undefined && isUnder(this.shownRun.dir, runFolder)) {
      this.shownRun = undefined;
      this.contents.clear();
      this.changed = new Set();
      this.refresh();
    }
  }

  pinned(): Set<string> {
    const stored = this.state.get<unknown>(PINNED_KEY);
    return new Set(Array.isArray(stored) ? stored.filter((each): each is string => typeof each === 'string') : []);
  }

  /** Pins or unpins the shown run (criterion 15). */
  setPinned(on: boolean): void {
    const dir = this.shownRun?.dir;
    if (dir === undefined) {
      return;
    }
    const pinned = this.pinned();
    if (on) {
      pinned.add(dir);
    } else {
      pinned.delete(dir);
    }
    void this.state.update(PINNED_KEY, [...pinned]).then(() => { this.updateContext(); });
  }

  getTreeItem(row: MutationViewRow): vscode.TreeItem {
    const collapsible = row.kind === 'mutant' ? vscode.TreeItemCollapsibleState.None : vscode.TreeItemCollapsibleState.Expanded;
    const item = new vscode.TreeItem(row.label, collapsible);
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
      item.contextValue = this.mutantContexts().get(row.mutant.nodeId) ?? 'testoMutant';
      item.tooltip = this.tooltip(row.mutant);
      item.command = { command: 'testo.mutations.showDiff', title: 'Show Diff', arguments: [row] };
    }
    return item;
  }

  getChildren(row?: MutationViewRow): MutationViewRow[] {
    const shown = this.shownRun;
    if (shown === undefined) {
      return [];
    }
    return row === undefined ? mutationRoots(shown.run, this.options) : mutationChildren(shown.run, row, this.options);
  }

  /** Opens the diff of [mutant] (criterion 16, Q4). */
  async showDiff(mutant: Mutant): Promise<void> {
    const name = this.fileName(mutant.file);
    const diff = mutantDiff(mutant, { fileName: name, text: this.content(mutant.file)?.toString('utf8'), changed: this.changed.has(mutant.file) });
    if (diff === undefined) {
      void vscode.window.showInformationMessage('The code of this mutant and its test output arrive once Infection finishes');
      return;
    }
    const left = this.documents.open(`Original/${name}`, diff.original);
    const right = this.documents.open(`Mutant/${name}`, diff.mutated);
    await vscode.commands.executeCommand('vscode.diff', left, right, diff.title, { preview: true, preserveFocus: true });
  }

  /** Opens what the tests printed over [mutant], or the run's own output, as a read-only document (criteria 12, 16). */
  async showOutput(mutant: Mutant | undefined): Promise<void> {
    const text = mutant === undefined ? this.shownRun?.run.log() : mutant.output;
    const name = mutant === undefined ? 'infection.log' : `${mutant.mutator}-${mutant.hash.slice(0, 8)}.log`;
    await vscode.window.showTextDocument(this.documents.open(name, text ?? ''), { preview: true });
  }

  /** Opens the file of [mutant] at its line (criterion 16). */
  async editSource(mutant: Mutant): Promise<void> {
    const local = this.localPath(mutant.file);
    if (local === undefined) {
      void vscode.window.showWarningMessage(`${mutant.file} is not in a workspace folder, so it is not opened.`);
      return;
    }
    const line = mutantLine(mutant, this.content(mutant.file)) ?? 0;
    const position = new vscode.Position(line, 0);
    await vscode.window.showTextDocument(vscode.Uri.file(local), { selection: new vscode.Range(position, position) });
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
    const line = mutantLine(mutant, this.content(mutant.file));
    return mutantTooltip(mutant, {
      fileName: this.fileName(mutant.file),
      ...(line === undefined ? {} : { line }),
      applied: this.appliedMutants().has(mutant.nodeId),
      changed: this.changed.has(mutant.file),
      tests: this.testsOf(mutant),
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
  /** The host path of a mutated file, inside the workspace folders only. */
  localPath(file: string): string | undefined {
    return runFilePath(this.shownRun?.localPaths.get(file) ?? file, this.roots());
  }

  private fileName(file: string): string {
    return path.basename(this.localPath(file) ?? file.replace(/\\/g, '/'));
  }

  private isRunFile(fsPath: string): boolean {
    const target = normalizePath(fsPath);
    return this.shownRun?.run.files.some((file) => this.localPath(file.path) === target) === true;
  }

  /** The text of a mutated file as the editor holds it, or as saved when it is not open (criterion 20). */
  currentText(file: string): string | undefined {
    const local = this.localPath(file);
    const open = local === undefined ? undefined : vscode.workspace.textDocuments.find((document) => document.uri.scheme === 'file' && normalizePath(document.uri.fsPath) === local);
    return open?.getText() ?? this.content(file)?.toString('utf8');
  }

  /** The node ids of the shown run's mutants written into their files (criterion 13, «applied»). */
  private appliedMutants(): ReadonlySet<string> {
    this.applied ??= new Set([...this.mutantContexts()].filter(([, context]) => context === 'testoMutant.revert').map(([nodeId]) => nodeId));
    return this.applied;
  }

  /** The context value of each mutant of the shown run, each file read once until the next refresh. */
  private mutantContexts(): ReadonlyMap<string, MutantContext> {
    this.contexts ??= mutantContexts(this.shownRun?.run.mutants ?? [], (file) => this.currentText(file));
    return this.contexts;
  }

  /** The bytes of a mutated file as saved, read once per shown run and change check. */
  private content(file: string): Buffer | undefined {
    if (!this.contents.has(file)) {
      const local = this.localPath(file);
      this.contents.set(file, local === undefined ? undefined : readRunFile(local));
    }
    return this.contents.get(file);
  }

  private checkChangedLater(): void {
    clearTimeout(this.changedTimer);
    this.changedTimer = setTimeout(() => { this.checkChanged(); }, CHANGED_DELAY_MS);
  }

  private checkChanged(): void {
    const shown = this.shownRun;
    this.contents.clear();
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
    void vscode.commands.executeCommand('setContext', 'testo.mutations.rerunning', this.rerunState(shown?.dir).rerunning);
    void vscode.commands.executeCommand('setContext', 'testo.mutations.grouping', this.grouping);
    void vscode.commands.executeCommand('setContext', 'testo.mutations.escapedOnly', this.escapedOnly);
    void vscode.commands.executeCommand('setContext', 'testo.mutations.pinned', shown !== undefined && this.pinned().has(shown.dir));
  }
}
