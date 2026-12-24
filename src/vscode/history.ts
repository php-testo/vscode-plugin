import * as vscode from 'vscode';
import { historyRow, type RunColour } from '../testo/historyRows';
import { NONE_LEFT, repeatProfile, repeatRequest } from '../testo/repeatRequest';
import type { HistoryProfile, Retention } from '../testo/retention';
import type { ClearMode, ListedRun } from '../testo/runFolders';
import { loadReplay, REPLAY_BUSY, REPLAY_NEWER, replayLog, replayReports, type ReplayClock } from '../testo/runReplay';
import type { RunObserver } from '../testo/runObserver';
import type { RunScope } from '../testo/runScope';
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

const ICONS: Readonly<Record<HistoryProfile, string>> = { run: 'play', debug: 'debug-alt', coverage: 'coverage', mutation: 'beaker' };
const COLOURS: Readonly<Record<RunColour, string>> = { passed: 'testing.iconPassed', failed: 'testing.iconFailed', cancelled: 'disabledForeground' };
const CLEAR_QUESTION =
  'Delete the archived Testo runs of this workspace, including the reports captured with them? The run the panel shows leaves the history but keeps its files until the next cleanup.';

/** The «Testo History» view, its commands and the panel's run actions (spec S7, criteria 8, 9, 11–19): a thin adapter. */
export class History implements vscode.TreeDataProvider<ListedRun>, vscode.Disposable {
  private readonly changed = new vscode.EventEmitter<undefined>();
  readonly onDidChangeTreeData = this.changed.event;
  private shownReplay: Shown | undefined;
  private readonly subscriptions: { dispose(): void }[];

  constructor(
    private readonly reports: ReportService,
    private readonly panel: HistoryPanel,
    private readonly clock: ReplayClock,
    private readonly tree: TestTree,
    private readonly profiles: ReadonlyMap<HistoryProfile, ProfileRunner>,
    /** Runs a CodeLens scope again (S7 0.6, criterion 17). */
    private readonly runScope: (folder: vscode.WorkspaceFolder, scope: RunScope) => Promise<void>,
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
    return [
      vscode.window.registerTreeDataProvider(HISTORY_VIEW_ID, this),
      command('testo.history.replay', (row) => this.replay(row)),
      command('testo.history.repeat', (row) => this.repeat(row)),
      command('testo.history.keep', (row) => { this.setRetention(row, 'auto'); }),
      command('testo.history.discard', (row) => { this.setRetention(row, 'discard'); }),
      command('testo.history.lock', (row) => { this.setRetention(row, 'locked'); }),
      command('testo.history.clear', () => this.clear()),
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
    item.description = row.description;
    item.iconPath = new vscode.ThemeIcon(ICONS[row.icon], new vscode.ThemeColor(COLOURS[row.colour]));
    item.contextValue = `testoRun-${run.manifest.retention}`;
    item.command = { command: 'testo.history.replay', title: 'Replay', arguments: [run] };
    return item;
  }

  getChildren(): ListedRun[] {
    return this.reports.history.list();
  }

  dispose(): void {
    for (const each of this.subscriptions) {
      each.dispose();
    }
  }

  /** Whether a run is in progress; read anew after each await. */
  private busy(): boolean {
    return this.reports.history.running;
  }

  private shown(): Shown | undefined {
    const live = this.reports.currentRunId();
    return this.shownReplay ?? (live === undefined ? undefined : { id: live, replay: false });
  }

  /** The run a command acts on: the clicked row, else the run the panel shows, in progress or not. */
  private target(row: ListedRun | undefined): { readonly id: string; readonly path: string } | undefined {
    const id = row?.id ?? this.shown()?.id;
    return id === undefined ? undefined : { id, path: this.reports.history.pathOf(id) };
  }

  /** Criteria 13, 14, 16. */
  private async replay(row: ListedRun | undefined): Promise<void> {
    const run = this.target(row);
    if (run === undefined) {
      return;
    }
    if (this.busy()) {
      void vscode.window.showInformationMessage(REPLAY_BUSY);
      return;
    }
    const loaded = loadReplay(run.path);
    if (loaded.kind !== 'replay') {
      void vscode.window.showErrorMessage(loaded.kind === 'newer' ? REPLAY_NEWER : `Cannot read the Testo run ${run.id}.`);
      return;
    }
    await vscode.commands.executeCommand('testo.panel.focus');
    // A run may have started while the panel opened; it owns the panel now (criterion 14).
    if (this.busy()) {
      void vscode.window.showInformationMessage(REPLAY_BUSY);
      return;
    }
    this.shownReplay = { id: run.id, replay: true };
    this.panel.setReplayTitle(loaded.manifest.label);
    replayLog(loaded.log, loaded.manifest.startedAt, this.panel.session, this.clock);
    this.reports.showReplay(replayReports(loaded.manifest.reports ?? [], run.path));
    this.refresh();
  }

  /** Criteria 17, 18: the request is rebuilt over the tests that exist now. */
  private async repeat(row: ListedRun | undefined): Promise<void> {
    const run = this.target(row);
    const manifest = run === undefined ? undefined : loadReplay(run.path);
    if (manifest?.kind !== 'replay') {
      return;
    }
    const folders = (vscode.workspace.workspaceFolders ?? []).map((folder) => ({ name: folder.name, path: folder.uri.fsPath }));
    const rebuilt = repeatRequest(manifest.manifest.request, folders, (id) => this.tree.itemById(id));
    if (rebuilt.missing.length > 0) {
      void vscode.window.showWarningMessage(`These tests of the run no longer exist: ${rebuilt.missing.join(', ')}`);
    }
    if (rebuilt.kind === 'none') {
      void vscode.window.showInformationMessage(NONE_LEFT);
      return;
    }
    if (rebuilt.kind === 'scope') {
      const folder = vscode.workspace.getWorkspaceFolder(vscode.Uri.file(rebuilt.folder.path));
      if (folder !== undefined) {
        await this.runScope(folder, rebuilt.scope);
      }
      return;
    }
    const profile = repeatProfile(manifest.manifest.profile, new Set(this.profiles.keys()));
    const start = this.profiles.get(profile);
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
    const unlocked = 'Delete Unlocked';
    const all = 'Delete All';
    const choice = await vscode.window.showWarningMessage(CLEAR_QUESTION, { modal: true }, unlocked, all);
    if (choice === undefined) {
      return;
    }
    const mode: ClearMode = choice === all ? 'all' : 'unlocked';
    const shown = this.shown();
    const failures = this.reports.history.clear(mode, new Set(shown === undefined ? [] : [shown.id]));
    if (failures.length > 0) {
      void vscode.window.showErrorMessage(failures.join('\n'));
    }
    this.refresh();
  }

  /** Redraws the view and the panel title's checked retention (criteria 11, 19). */
  private refresh(): void {
    this.changed.fire(undefined);
    const shown = this.shown();
    const retention = shown === undefined ? undefined : this.reports.history.manifestOf(shown.id)?.retention;
    void vscode.commands.executeCommand('setContext', 'testo.panel.run', shown !== undefined);
    void vscode.commands.executeCommand('setContext', 'testo.panel.replay', shown?.replay === true);
    void vscode.commands.executeCommand('setContext', 'testo.panel.retention', retention ?? 'auto');
  }
}
