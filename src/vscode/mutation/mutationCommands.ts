import { existsSync } from 'node:fs';
import * as path from 'node:path';
import * as vscode from 'vscode';
import type { FormTarget } from '../../form/target';
import type { MutationArchive } from '../../testo/infection/archive';
import { latestReport, mutationCatalog, runEntries } from '../../testo/infection/catalog';
import { HTML_REPORT, type MutationLaunch } from '../../testo/infection/launch';
import { mutationOptionsTarget } from '../../testo/infection/optionsTarget';
import { mutationTitle, progressText } from '../../testo/infection/model';
import { endNotice } from '../../testo/infection/runEnd';
import { endedRun, hiddenMutators, mutatorsOf, shownFromArchive, type ShownMutationRun } from '../../testo/infection/shownRun';
import type { MutationViewRow } from '../../testo/infection/view';
import { pickerOrder, pickerText } from '../../testo/infection/viewText';
import type { ListedRun } from '../../testo/runFolders';
import { MUTATIONS_VIEW_ID, type MutationsView } from './mutationsView';
import { showSetupNotice } from './setupNotice';

/** A mutation run as `startMutationRun` started it. */
export type StartedMutationRun = Extract<MutationLaunch, { kind: 'started' }>;

const SHOW = 'Show Mutations';
const OPEN_REPORT = 'Open the Mutation Report';

/** The commands of the Mutations view (spec S9, criteria 9, 11–16) and the live runs it follows. */
export class MutationCommands {
  /** The live runs [follow] shows, by their folder. */
  private readonly followed = new Map<string, ShownMutationRun>();

  constructor(
    private readonly view: MutationsView,
    private readonly archive: MutationArchive,
    /** The Testo runs of the history. */
    private readonly history: () => readonly ListedRun[],
    /** The folder of a history row, or of the run the panel shows when there is no row. */
    private readonly runFolderOf: (row: ListedRun | undefined) => string | undefined = () => undefined,
  ) {}

  /** Hears that a followed mutation run ended, its report written or not. */
  runEnded: (() => void) | undefined;

  /** Stops the rerun of the kept run in [dir] (criterion 18). */
  stopRerun: (dir: string) => unknown = () => undefined;
  /** Opens Infection's HTML report at a path (criteria 2, 11, 25). */
  openReportFile: (report: string) => Promise<void> = () => Promise.resolve();

  /** Opens the run configuration form at [target]; [fallback] gives criterion 11's folder (spec S11, criterion 23). */
  openOptions: ((target: FormTarget) => void) | undefined;
  optionsFallback: () => string = () => '';
  /** The names of the named profiles the form can open (criterion 24). */
  optionsProfiles: () => readonly string[] = () => [];

  register(): vscode.Disposable[] {
    const view = this.view;
    const command = (id: string, run: (row: MutationViewRow | undefined) => unknown): vscode.Disposable =>
      vscode.commands.registerCommand(id, (row?: MutationViewRow) => run(row));
    return [
      command('testo.mutations.groupByFile', () => { view.setGrouping('file'); }),
      command('testo.mutations.groupByMutator', () => { view.setGrouping('mutator'); }),
      command('testo.mutations.groupByStatus', () => { view.setGrouping('status'); }),
      command('testo.mutations.showOnlyEscaped', () => { view.setEscapedOnly(true); }),
      command('testo.mutations.showAll', () => { view.setEscapedOnly(false); }),
      command('testo.mutations.filterByMutator', () => this.filterByMutator()),
      command('testo.mutations.selectRun', () => this.selectRun()),
      vscode.commands.registerCommand('testo.mutationRuns', (row?: ListedRun) => this.selectRun(this.testoRunIdOf(row))),
      vscode.commands.registerCommand('testo.openMutationReport', (row?: ListedRun) => this.openReport(this.testoRunIdOf(row))),
      command('testo.mutations.pin', () => { view.setPinned(true); }),
      command('testo.mutations.unpin', () => { view.setPinned(false); }),
      command('testo.mutations.stop', () => { const shown = view.shown; return shown?.stop?.() ?? (shown === undefined ? undefined : this.stopRerun(shown.dir)); }),
      command('testo.mutations.options', () => { this.openOptions?.(this.optionsTarget()); }),
    ];
  }

  /** Where «Mutation Options…» opens the form: the shown run's folder defaults at Mutation (spec S11, criterion 23). */
  optionsTarget(): FormTarget {
    const folders = (vscode.workspace.workspaceFolders ?? []).map((folder) => ({ name: folder.name, uri: folder.uri.toString() }));
    return mutationOptionsTarget(this.view.shown?.dir, this.history(), folders, this.optionsFallback(), this.optionsProfiles());
  }

  /** The runs Infection is still writing, which [follow] shows. */
  liveRuns(): ShownMutationRun[] {
    return [...this.followed.values()];
  }

  /** Shows the run in [dir], live or kept (criterion 15; spec S15, criterion 4); false when it cannot be read. */
  showRun(dir: string): boolean {
    const live = this.followed.get(dir);
    if (live === undefined) {
      return this.showArchived(dir);
    }
    this.view.show(live);
    return true;
  }

  /** Shows the kept run in [dir]; false when it cannot be read. */
  showArchived(dir: string): boolean {
    const archived = this.archive.load(dir);
    if (archived === undefined) {
      return false;
    }
    this.view.show(shownFromArchive(archived));
    return true;
  }

  /** Shows [launch] while Infection runs, then tells how it ended (criteria 9, 11, 12, 15). */
  async follow(launch: StartedMutationRun, title: string, toHost: (interpreterPath: string) => string | undefined = (file) => file): Promise<void> {
    const startedAt = Date.now();
    const localPaths = new Map<string, string>();
    const live: ShownMutationRun = {
      dir: launch.dir,
      run: launch.run,
      startedAt,
      localPaths,
      fingerprints: new Map(),
      stop: () => launch.stop(),
    };
    this.view.show(live);
    // Infection started: its view comes up, the focus stays where it was (S22 criterion 7). A rerun of chosen mutants does not come here.
    void vscode.commands.executeCommand(`${MUTATIONS_VIEW_ID}.focus`, { preserveFocus: true });
    this.followed.set(launch.dir, live);
    let reportProgress: (message: string) => void = () => undefined;
    // «Mutation testing: <title>» with «<d> of <t> mutants» while Infection runs; cancelling it is Stop (criteria 9, 10).
    void vscode.window.withProgress(
      { location: vscode.ProgressLocation.Notification, title: mutationTitle(title), cancellable: true },
      (progress, token) => {
        reportProgress = (message) => {
          progress.report({ message });
        };
        reportProgress(progressText(launch.run));
        const cancel = token.onCancellationRequested(() => {
          void launch.stop();
        });
        return launch.finished.then(() => undefined, () => undefined).finally(() => {
          cancel.dispose();
        });
      },
    );
    const timer = setInterval(() => {
      reportProgress(progressText(launch.run));
      const known = localPaths.size;
      for (const file of launch.run.files) {
        const host = toHost(file.path);
        if (host !== undefined) {
          localPaths.set(file.path, host);
        }
      }
      if (localPaths.size > known) {
        this.view.pathsChanged();
      } else {
        this.view.refresh();
      }
    }, 500);
    const result = await launch.finished.finally(() => {
      clearInterval(timer);
      this.followed.delete(launch.dir);
    });
    this.runEnded?.();
    const notice = endNotice(result, title);
    const ended = endedRun(launch.dir, result, notice, () => launch.stop(), Date.now);
    if (this.view.shown?.dir === launch.dir) {
      this.view.show(ended);
    }
    if (notice.actions !== undefined) {
      // Failed before its first mutant: its output and the setup say why (spec S13, criterion 18).
      await showSetupNotice(notice.severity, notice.text, notice.actions, {
        showOutput: async () => {
          this.view.show(ended);
          await vscode.commands.executeCommand(`${MUTATIONS_VIEW_ID}.focus`);
          await vscode.commands.executeCommand('testo.mutations.showOutput');
        },
      });
      return;
    }
    const report = path.join(launch.dir, HTML_REPORT);
    const buttons = [SHOW, ...(existsSync(report) ? [OPEN_REPORT] : [])];
    const show = notice.severity === 'error' ? vscode.window.showErrorMessage : notice.severity === 'warning' ? vscode.window.showWarningMessage : vscode.window.showInformationMessage;
    const choice = await show(notice.text, ...buttons);
    if (choice === SHOW) {
      this.view.show(ended);
      await vscode.commands.executeCommand(`${MUTATIONS_VIEW_ID}.focus`);
    } else if (choice === OPEN_REPORT) {
      await this.openReportFile(report);
    }
  }

  /** Shows the run busy in [dir], live or a kept run being rerun, and focuses the view (criterion 5). */
  async showFollowed(dir: string): Promise<void> {
    const live = this.followed.get(dir);
    if (live !== undefined) {
      this.view.show(live);
    } else if (this.view.shown?.dir !== dir && !this.showArchived(dir)) {
      return;
    }
    await vscode.commands.executeCommand(`${MUTATIONS_VIEW_ID}.focus`);
  }

  /** «Filter by Mutator» (criterion 14): the checked mutators are shown. */
  private async filterByMutator(): Promise<void> {
    const shown = this.view.shown;
    if (shown === undefined) {
      return;
    }
    const mutators = mutatorsOf(shown.run);
    const hidden = this.view.options.hiddenMutators;
    const picked = await vscode.window.showQuickPick(
      mutators.map((label) => ({ label, picked: !hidden.has(label) })),
      { canPickMany: true, title: 'Filter by Mutator' },
    );
    if (picked !== undefined) {
      this.view.setHiddenMutators(hiddenMutators(mutators, picked.map((each) => each.label)));
    }
  }

  /** The id of the Testo run of [row], or of the panel's. */
  private testoRunIdOf(row: ListedRun | undefined): string | undefined {
    const folder = this.runFolderOf(row);
    return folder === undefined ? undefined : path.basename(folder);
  }

  /** «Open Mutation Report» of a Testo run (criterion 2): the report of its newest mutation run that wrote one. */
  private async openReport(testoRunId: string | undefined): Promise<void> {
    if (testoRunId === undefined) {
      return;
    }
    const report = latestReport(mutationCatalog(this.history(), this.archive), testoRunId, existsSync);
    if (report === undefined) {
      void vscode.window.showInformationMessage('No mutation report for this run yet.');
      return;
    }
    await this.openReportFile(report);
  }

  /**
   * «Select Mutation Run…» (criterion 15): pinned runs first, then the others, newest first; only those of
   * [testoRunId] for «Mutation Runs…» of a run (criterion 2).
   */
  private async selectRun(testoRunId?: string): Promise<void> {
    const pinned = this.view.pinned();
    const catalog = mutationCatalog(this.history(), this.archive, this.liveRuns());
    const entries = pickerOrder(testoRunId === undefined ? catalog : runEntries(catalog, testoRunId), pinned);
    const picked = await vscode.window.showQuickPick(
      entries.map((entry) => ({
        label: `${pinned.has(entry.dir) ? '$(pinned) ' : ''}${pickerText(entry.picker)}`,
        description: new Date(entry.startedAt).toLocaleString(),
        dir: entry.dir,
      })),
      { title: 'Select Mutation Run', placeHolder: entries.length === 0 ? 'No mutation runs yet' : 'A mutation run to show' },
    );
    if (picked !== undefined && !this.showRun(picked.dir)) {
      void vscode.window.showErrorMessage(`Cannot read the mutation run in ${picked.dir}.`);
    }
  }
}
