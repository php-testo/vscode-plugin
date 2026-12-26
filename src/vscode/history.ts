import { homedir } from 'node:os';
import * as vscode from 'vscode';
import { historyRow, isMutableRun, panelRunContext, runContextValue, type RunColour } from '../testo/historyRows';
import { NO_RUN_SHOWN, repeatNotice, repeatPreset, repeatRequest, repeatsIn, repeatTarget, SCOPE_RUN_ONLY } from '../testo/repeatRequest';
import type { HistoryProfile, Retention } from '../testo/retention';
import { CLEAR_CHOICES, CLEAR_QUESTION, clearMode, type ListedRun } from '../testo/runFolders';
import { loadReplay, REPLAY_BUSY, REPLAY_NEWER, replayLog, replayReports, type ReplayClock } from '../testo/runReplay';
import type { RunObserver } from '../testo/runObserver';
import type { RunScope } from '../testo/runScope';
import { exportFailedMessage, exportFileName, exportRun, exportedMessage, NO_RUN } from '../testo/runZip';
import type { ReportService } from './reports';
import type { TestTree } from './testTree';

export const HISTORY_VIEW_ID = 'testo.history';

/** What the history needs of the panel: its session as an observer, and its title. */
export interface HistoryPanel {
  readonly session: RunObserver;
  setReplayTitle(label: string | undefined): void;
}

/** Starts a run of [profile]; the runner's method for it. */
export type ProfileRunner = (request: vscode.TestRunRequest, token: vscode.CancellationToken) => Promise<void>;

/** The run the panel shows: the latest live run, or a replay. */
interface Shown {
  readonly id: string;
  readonly replay: boolean;
}

/** The kinds of the commands `testo.rerun.<kind>`: the Rerun split button and the «Rerun ▸» submenu (S13 criteria 7, 8). */
const RERUN_KINDS: readonly HistoryProfile[] = ['run', 'debug', 'coverage', 'mutation'];
const ICONS: Readonly<Record<HistoryProfile, string>> = { run: 'play', debug: 'debug-alt', coverage: 'coverage', mutation: 'beaker' };
const COLOURS: Readonly<Record<RunColour, string>> = { passed: 'testing.iconPassed', failed: 'testing.iconFailed', cancelled: 'disabledForeground' };

/** The «History» view of the Testo sidebar, its commands and the panel's run actions (spec S7, criteria 8, 9, 11–19): a thin adapter. */
export class History implements vscode.TreeDataProvider<ListedRun>, vscode.Disposable {
  private readonly changed = new vscode.EventEmitter<undefined>();
  readonly onDidChangeTreeData = this.changed.event;
  private shownReplay: Shown | undefined;
  private view: vscode.TreeView<ListedRun> | undefined;
  private readonly subscriptions: { dispose(): void }[];
  /** The runner of the named profile [name] of [kind], while one exists (spec S11, criterion 24). */
  namedRunner: (name: string, kind: HistoryProfile) => ProfileRunner | undefined = () => undefined;
  /** The built-in runner of [kind] with the presets a run recorded, by folder (spec S14, criteria 12, 12a). */
  presetRunner: ((presets: Readonly<Record<string, string>>, kind: HistoryProfile) => ProfileRunner) | undefined;

  constructor(
    private readonly reports: ReportService,
    private readonly panel: HistoryPanel,
    private readonly clock: ReplayClock,
    private readonly tree: TestTree,
    private readonly profiles: ReadonlyMap<HistoryProfile, ProfileRunner>,
    /** Runs a CodeLens scope again (S7 0.6, criterion 17), with the presets the run recorded (spec S14, criterion 12). */
    private readonly runScope: (folder: vscode.WorkspaceFolder, scope: RunScope, presets: Readonly<Record<string, string>> | undefined) => Promise<void>,
    /** Whether a run is in progress, one whose folder could not be made included (criterion 14). */
    private readonly running: () => boolean,
    /** Whether a mutation run of [run] wrote its HTML report (S9 criterion 2). */
    private readonly hasMutationReport: (run: ListedRun) => boolean = () => false,
  ) {
    this.subscriptions = [
      this.changed,
      reports.onDidArchive(() => {
        this.refresh();
      }),
      reports.onDidStartRun(() => {
        this.liveRunStarted();
      }),
    ];
  }

  /** Registers the view and the commands. */
  register(): vscode.Disposable[] {
    const command = (id: string, run: (run: ListedRun | undefined) => unknown): vscode.Disposable =>
      vscode.commands.registerCommand(id, (row?: ListedRun) => run(row));
    this.view = vscode.window.createTreeView(HISTORY_VIEW_ID, { treeDataProvider: this });
    return [
      this.view,
      command('testo.history.replay', (row) => this.replay(row)),
      command('testo.history.repeat', (row) => this.repeat(row)),
      ...RERUN_KINDS.map((kind) => command(`testo.rerun.${kind}`, (row) => this.repeat(row, kind))),
      command('testo.history.keep', (row) => { this.setRetention(row, 'auto'); }),
      command('testo.history.discard', (row) => { this.setRetention(row, 'discard'); }),
      command('testo.history.lock', (row) => { this.setRetention(row, 'locked'); }),
      command('testo.history.clear', () => this.clear()),
      vscode.commands.registerCommand('testo.history.export', (row?: ListedRun, target?: unknown) =>
        this.exportTo(row, target instanceof vscode.Uri ? target : undefined),
      ),
      vscode.commands.registerCommand('testo.history.import', (source?: unknown) => this.importFrom(source instanceof vscode.Uri ? source : undefined)),
      command('testo.history.reveal', (row) => this.reveal(row)),
    ];
  }

  /** A live run started: the panel shows it. */
  private liveRunStarted(): void {
    this.shownReplay = undefined;
    this.panel.setReplayTitle(undefined);
    this.refresh();
  }

  getTreeItem(run: ListedRun): vscode.TreeItem {
    const row = historyRow(run.manifest, { shown: run.id === this.shown()?.id, formatTime: (ms) => new Date(ms).toLocaleString() });
    const item = new vscode.TreeItem(row.label, vscode.TreeItemCollapsibleState.None);
    // Reveal finds a run by its id: the history lists new objects on each read.
    item.id = run.id;
    item.description = row.description;
    item.iconPath = new vscode.ThemeIcon(ICONS[row.icon], new vscode.ThemeColor(COLOURS[row.colour]));
    item.contextValue = runContextValue(run.manifest, this.hasMutationReport(run));
    item.command = { command: 'testo.history.replay', title: 'Replay', arguments: [run] };
    return item;
  }

  getChildren(): ListedRun[] {
    return this.reports.history.list();
  }

  /** The runs are the view's top rows. */
  getParent(): undefined {
    return undefined;
  }

  /** The ids of the selected runs. */
  selectedIds(): readonly string[] {
    return (this.view?.selection ?? []).map((run) => run.id);
  }

  /** Selects the run [id] in the view and focuses it (spec S15, criterion 6); false when the history has no such run. */
  async revealRun(id: string): Promise<boolean> {
    const run = this.reports.history.list().find((each) => each.id === id);
    if (run === undefined || this.view === undefined) {
      return false;
    }
    // A collapsed or never opened pane takes no selection: open it first.
    await vscode.commands.executeCommand(`${HISTORY_VIEW_ID}.focus`);
    await this.view.reveal(run, { select: true, focus: true });
    return true;
  }

  /** The runs the view lists (criterion 11). */
  listed(): readonly ListedRun[] {
    return this.reports.history.list();
  }

  /** The id of the run the panel shows, live or replayed. */
  shownId(): string | undefined {
    return this.shown()?.id;
  }

  dispose(): void {
    for (const each of this.subscriptions) {
      each.dispose();
    }
  }

  /** Whether a run is in progress; read anew after each await. */
  private busy(): boolean {
    return this.running();
  }

  private shown(): Shown | undefined {
    const live = this.reports.currentRunId();
    return this.shownReplay ?? (live === undefined ? undefined : { id: live, replay: false });
  }

  /** The folder of [row], or of the run the panel shows when there is no row. */
  runFolderOf(row: ListedRun | undefined): string | undefined {
    return this.target(row)?.path;
  }

  /** A mutation run ended: «Open Mutation Report» may apply now (S9 criterion 2). */
  mutationRunEnded(): void {
    this.refresh();
  }

  /** The run a command acts on: the clicked row, else the run the panel shows, in progress or not. */
  private target(row: ListedRun | undefined): { readonly id: string; readonly path: string } | undefined {
    const id = row?.id ?? this.shown()?.id;
    return id === undefined ? undefined : { id, path: this.reports.history.pathOf(id) };
  }

  /** Criteria 13, 14, 16: true when the panel shows the run now, false when it was refused or unreadable. */
  private async replay(row: ListedRun | undefined): Promise<boolean> {
    const run = this.target(row);
    if (run === undefined) {
      return false;
    }
    if (this.busy()) {
      void vscode.window.showInformationMessage(REPLAY_BUSY);
      return false;
    }
    const loaded = loadReplay(run.path);
    if (loaded.kind !== 'replay') {
      void vscode.window.showErrorMessage(loaded.kind === 'newer' ? REPLAY_NEWER : `Cannot read the Testo run ${run.id}.`);
      return false;
    }
    await vscode.commands.executeCommand('testo.results.focus');
    // A run may have started while the panel opened; it owns the panel now (criterion 14).
    if (this.busy()) {
      void vscode.window.showInformationMessage(REPLAY_BUSY);
      return false;
    }
    this.shownReplay = { id: run.id, replay: true };
    this.panel.setReplayTitle(loaded.manifest.label);
    replayLog(loaded.log, loaded.manifest.startedAt, this.panel.session, this.clock);
    this.reports.showReplay(run.id, replayReports(loaded.manifest.reports ?? [], run.path));
    this.refresh();
    return true;
  }

  /**
   * Criteria 17, 18: the request is rebuilt over the tests that exist now; [kind] runs it in another kind (S13
   * criterion 8). A CodeLens scope runs as its lens does, in Run only.
   */
  private async repeat(row: ListedRun | undefined, kind?: HistoryProfile): Promise<void> {
    const run = this.target(row);
    if (run === undefined) {
      void vscode.window.showInformationMessage(NO_RUN_SHOWN);
      return;
    }
    const manifest = loadReplay(run.path);
    if (manifest.kind !== 'replay') {
      return;
    }
    const folders = (vscode.workspace.workspaceFolders ?? []).map((folder) => ({ name: folder.name, path: folder.uri.fsPath }));
    const rebuilt = repeatRequest(manifest.manifest.request, folders, (id) => this.tree.itemById(id));
    if (!repeatsIn(rebuilt, kind)) {
      void vscode.window.showInformationMessage(SCOPE_RUN_ONLY);
      return;
    }
    const notice = repeatNotice(rebuilt);
    if (notice !== undefined) {
      void (notice.severity === 'warning' ? vscode.window.showWarningMessage(notice.text) : vscode.window.showInformationMessage(notice.text));
    }
    if (rebuilt.kind === 'none') {
      return;
    }
    if (rebuilt.kind === 'scope') {
      const folder = vscode.workspace.getWorkspaceFolder(vscode.Uri.file(rebuilt.folder.path));
      if (folder !== undefined) {
        await this.runScope(folder, rebuilt.scope, manifest.manifest.presets);
      }
      return;
    }
    const preset = this.presetRunner === undefined ? undefined : repeatPreset(manifest.manifest, kind);
    const target = repeatTarget(manifest.manifest, new Set(this.profiles.keys()), (name, named) => this.namedRunner(name, named) !== undefined, kind);
    const start =
      preset !== undefined ? this.presetRunner?.(preset.presets, preset.kind) : 'named' in target ? this.namedRunner(target.named, target.kind) : this.profiles.get(target.builtIn);
    if (start === undefined) {
      return;
    }
    const request = new vscode.TestRunRequest(rebuilt.kind === 'all' ? undefined : [...rebuilt.include], [...rebuilt.exclude]);
    const cancellation = new vscode.CancellationTokenSource();
    try {
      await start(request, cancellation.token);
    } finally {
      cancellation.dispose();
    }
  }

  /** Criterion 8. */
  private setRetention(row: ListedRun | undefined, retention: Retention): void {
    const run = this.target(row);
    if (run === undefined) {
      return;
    }
    const failure = this.reports.history.setRetention(run.id, retention);
    if (failure !== undefined) {
      void vscode.window.showErrorMessage(failure);
    }
    this.refresh();
  }

  /** Criterion 9. */
  private async clear(): Promise<void> {
    const mode = clearMode(await vscode.window.showWarningMessage(CLEAR_QUESTION, { modal: true }, ...CLEAR_CHOICES));
    if (mode === undefined) {
      return;
    }
    const shown = this.shown();
    const failures = this.reports.history.clear(mode, new Set(shown === undefined ? [] : [shown.id]));
    if (failures.length > 0) {
      void vscode.window.showErrorMessage(failures.join('\n'));
    }
    this.refresh();
  }

  /** Criterion 20: a complete run only; [target] skips the save dialog. */
  private async exportTo(row: ListedRun | undefined, target: vscode.Uri | undefined): Promise<void> {
    const run = this.target(row);
    const manifest = run === undefined ? undefined : this.reports.history.manifestOf(run.id);
    if (run === undefined || manifest?.endedAt === undefined) {
      return;
    }
    const near = vscode.workspace.workspaceFolders?.[0]?.uri ?? vscode.Uri.file(homedir());
    const zip =
      target ??
      (await vscode.window.showSaveDialog({
        defaultUri: vscode.Uri.joinPath(near, exportFileName(manifest.label, manifest.startedAt)),
        filters: { 'Testo run': ['zip'] },
        title: 'Export Testo Run',
      }));
    if (zip === undefined) {
      return;
    }
    const result = exportRun(run.path, zip.fsPath);
    if (result.kind === 'exported') {
      void vscode.window.showInformationMessage(exportedMessage(zip.fsPath));
    } else {
      void vscode.window.showErrorMessage(exportFailedMessage(result.reason));
    }
  }

  /** Criteria 21, 22: the imported run is replayed, or refused by the replay while a run is in progress. */
  private async importFrom(source: vscode.Uri | undefined): Promise<void> {
    const zip =
      source ??
      (await vscode.window.showOpenDialog({ canSelectMany: false, filters: { 'Testo run': ['zip'] }, title: 'Import Testo Run' }))?.[0];
    if (zip === undefined) {
      return;
    }
    const imported = this.reports.history.importZip(zip.fsPath);
    if (imported.kind !== 'imported') {
      void vscode.window.showErrorMessage(imported.kind === 'newer' ? REPLAY_NEWER : NO_RUN);
      return;
    }
    this.refresh();
    const manifest = this.reports.history.manifestOf(imported.id);
    if (manifest !== undefined) {
      await this.replay({ id: imported.id, path: imported.path, manifest });
    }
  }

  /** Criterion 23. */
  private async reveal(row: ListedRun | undefined): Promise<void> {
    const run = this.target(row);
    if (run !== undefined) {
      await vscode.commands.executeCommand('revealFileInOS', vscode.Uri.file(run.path));
    }
  }

  /** Redraws the view and the panel title's checked retention (criteria 11, 19). */
  private refresh(): void {
    this.changed.fire(undefined);
    const shown = this.shown();
    const manifest = shown === undefined ? undefined : this.reports.history.manifestOf(shown.id);
    const context = panelRunContext(shown, manifest?.retention);
    void vscode.commands.executeCommand('setContext', 'testo.panel.run', context.run);
    void vscode.commands.executeCommand('setContext', 'testo.panel.replay', context.replay);
    void vscode.commands.executeCommand('setContext', 'testo.panel.retention', context.retention);
    void vscode.commands.executeCommand('setContext', 'testo.panel.complete', manifest?.endedAt !== undefined);
    void vscode.commands.executeCommand('setContext', 'testo.panel.mutable', isMutableRun(manifest));
    const report = shown !== undefined && manifest?.endedAt !== undefined && this.hasMutationReport({ id: shown.id, path: this.reports.history.pathOf(shown.id), manifest });
    void vscode.commands.executeCommand('setContext', 'testo.panel.mutationReport', report);
  }
}
