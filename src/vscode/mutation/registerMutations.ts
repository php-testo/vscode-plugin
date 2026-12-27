import { existsSync } from 'node:fs';
import * as path from 'node:path';
import * as vscode from 'vscode';
import type { Parser } from 'web-tree-sitter';
import type { FormTarget } from '../../form/target';
import type { MutationArchive } from '../../testo/infection/archive';
import { mutationCatalog } from '../../testo/infection/catalog';
import { HTML_REPORT } from '../../testo/infection/launch';
import type { MutantDiffContent, MutantDiffState } from '../../testo/infection/mutantDiffPage';
import type { MutationViewRow } from '../../testo/infection/view';
import type { ListedRun } from '../../testo/runFolders';
import type { TestoProfile } from '../../testo/profiles';
import type { PhpLocator } from '../phpLocator';
import { MutantDiffView } from './mutantDiffView';
import { MutateFiles } from './mutateFiles';
import { MutationCommands, type StartedMutationRun } from './mutationCommands';
import { MutationDocuments } from './mutationDocuments';
import { MutationEdits } from './mutationEdits';
import { MutationLineActions } from './mutationLineActions';
import { MutationReportTabs } from './mutationReport';
import { MutationMarks } from './mutationMarks';
import { MutationOpeners } from './mutationOpeners';
import { MutationReruns } from './mutationReruns';
import { MutationStarter, type FolderValues } from './mutationStarter';
import { MutationTests } from './mutationTests';
import { MUTATIONS_VIEW_ID, MutationsView, type MutationsTreeRow } from './mutationsView';
import { MutationRunsView, type MutationRunRow } from './mutationRunsView';
import { MutationSetup } from './mutationSetup';
import type { SetupCheck } from '../../testo/infection/setupChecks';
import type { ActivePresetRun } from '../../testo/runPresets/activePreset';

/** What the extension tests read of mutation testing: the Mutations view and the editor marks. */
export interface MutationsApi {
  showArchived(dir: string): boolean;
  /** Shows a started mutation run while it goes; settles once its end notice is answered. */
  follow(launch: StartedMutationRun, title: string): Promise<void>;
  rows(row?: MutationViewRow): MutationViewRow[];
  /** The top rows of the Mutations view: of the shown run, or the setup list while none is shown. */
  topRows(): readonly MutationsTreeRow[];
  /** The rows of «Mutation Runs» (spec S15). */
  runRows(): MutationRunRow[];
  /** Fires when «Mutation Runs» redraws. */
  readonly onDidChangeRunRows: vscode.Event<undefined>;
  message(): string | undefined;
  /** Whether the Mutations view is open on screen (S22 criteria 7, 8). */
  visible(): boolean;
  /** Opens Infection's HTML report at a path as «Open Mutation Report» does (criterion 25). */
  openReport(report: string): Promise<void>;
  /** The editor marks of the marked run (criteria 23, 24). */
  readonly marks: MutationMarks;
  /** What «Mutant Diff» shows now (spec S18). */
  mutantDiff(): MutantDiffContent;
  /** What «Mutant Diff» and its title offer now: the mode, and Apply or Revert by the shown mutant's context (spec S18). */
  mutantDiffState(): MutantDiffState;
  /** Runs the mutation setup checks and gives them (spec S13, criteria 12, 14). */
  checkSetup(): Promise<readonly SetupCheck[]>;
}

/** What mutation testing needs of the rest of the extension. */
export interface MutationHost {
  readonly context: vscode.ExtensionContext;
  readonly parser: Parser;
  readonly archive: MutationArchive;
  readonly phpLocator: PhpLocator;
  /** The Testo runs of the history. */
  readonly runs: () => readonly ListedRun[];
  /** The folder of a history row, or of the run the panel shows when there is no row. */
  readonly runFolderOf: (row: ListedRun | undefined) => string | undefined;
  /** Selects the Testo run [id] in «History» (spec S15, criterion 6). */
  readonly revealTestRun: (id: string) => Promise<boolean>;
  /** Fires when the history changes: a run archived, imported, cleared or deleted, or its retention changed. */
  readonly historyChanged: vscode.Event<unknown>;
  /** Hears that a followed mutation run ended. */
  readonly runEnded: () => void;
  /** Opens the run configuration form at a target (spec S11, criterion 23). */
  readonly openOptions: (target: FormTarget) => void;
  readonly optionsFallback: () => string;
  readonly namedProfiles: () => readonly TestoProfile[];
  /** The named profiles and preset profiles, which a recorded run names (spec S11, criterion 23). */
  readonly recordedProfiles: () => readonly TestoProfile[];
  /** The preset of a folder's file, while it is found (spec S14, criterion 12). */
  readonly presetRun: (folder: string, relativePath: string) => ActivePresetRun | undefined;
  readonly coverageProfile: vscode.TestRunProfile;
  /** The built-in Mutation profile, which the setup list starts (spec S13, criterion 13). */
  readonly mutationProfile: vscode.TestRunProfile;
  /** The method and function items of Test Explorer, by covering-test key. */
  readonly testItemsByKey: () => ReadonlyMap<string, vscode.TestItem>;
}

/** The parts of spec S9 the rest of the extension calls. */
export interface Mutations {
  readonly disposables: readonly { dispose(): void }[];
  readonly api: MutationsApi;
  /** Starts mutation testing of the processes of a run: after a Mutation profile run, or from «Mutate». */
  start(runFolder: string, afterProfileRun: boolean, values?: FolderValues): Promise<string | undefined>;
  /** The Testo run in [runFolder] was deleted: its mutation runs leave the view and the marks. */
  runRemoved(runFolder: string): void;
}

/** Builds the Mutations view, its commands, the starter, the reruns, the edits and the editor marks (spec S9). */
export function registerMutations(host: MutationHost): Mutations {
  const { context, parser, archive } = host;
  const statusIcons = vscode.Uri.joinPath(context.extensionUri, 'media', 'panel', 'icons');
  const workspaceRoots = (): string[] => (vscode.workspace.workspaceFolders ?? []).map((folder) => folder.uri.fsPath);
  const documents = new MutationDocuments();
  const view = new MutationsView(context.workspaceState, statusIcons, workspaceRoots);
  view.parser = parser;
  const setup = new MutationSetup({
    phpLocator: host.phpLocator,
    runs: host.runs,
    mutationProfile: host.mutationProfile,
    revealView: () => vscode.commands.executeCommand(`${MUTATIONS_VIEW_ID}.focus`),
    showList: () => { view.showSetup(); },
    inSight: () => view.visible && view.shown === undefined,
  });
  view.setup = setup;
  view.visibilityChanged = () => { setup.seen(); };
  const commands = new MutationCommands(view, archive, host.runs, host.runFolderOf);
  commands.runEnded = () => {
    host.runEnded();
    marks.historyChanged();
  };
  commands.openOptions = host.openOptions;
  commands.optionsFallback = host.optionsFallback;
  commands.optionsProfiles = () => host.namedProfiles().map((profile) => profile.name);
  const starter = new MutationStarter(archive, commands, host.phpLocator);
  starter.recordedProfiles = host.recordedProfiles;
  starter.presetRun = host.presetRun;
  const reruns = new MutationReruns(view, starter);
  commands.stopRerun = (dir) => reruns.stop(dir);
  const reportTabs = new MutationReportTabs();
  commands.openReportFile = (report) => reportTabs.open(report);
  const edits = new MutationEdits(view, (mutant) => view.localPath(mutant.file), parser);
  const tests = new MutationTests(view, host.coverageProfile, host.testItemsByKey);
  const marks = new MutationMarks(view, context.globalState, statusIcons, () => mutationCatalog(host.runs(), archive), (dir) => archive.load(dir), workspaceRoots);
  const mutateFiles = new MutateFiles(host.runs, starter);
  const runsView = new MutationRunsView({
    entries: () => mutationCatalog(host.runs(), archive, commands.liveRuns()),
    pinned: () => view.pinned(),
    shownDir: () => view.shown?.dir,
    show: (dir) => commands.showRun(dir),
    hasReport: (dir) => existsSync(path.join(dir, HTML_REPORT)),
    rerunning: (dir) => view.rerunState(dir).rerunning,
    setPinned: (dir, on) => { view.setPinned(on, dir); },
    openReport: (dir) => reportTabs.open(path.join(dir, HTML_REPORT)),
    rerun: (dir) => reruns.restart(dir),
    revealTestRun: (id) => host.revealTestRun(id),
  });
  const openers = new MutationOpeners(view, documents);
  const diffView = new MutantDiffView(context.extensionUri, context.globalState, view, edits, (mutant) => openers.showDiff(mutant));
  const lineActions = new MutationLineActions(marks, view, (dir) => commands.showArchived(dir), reruns, edits, parser);
  return {
    disposables: [
      documents.register(),
      view,
      ...view.register(),
      ...setup.register(),
      setup.onDidChange(() => { view.refresh(); }),
      // A run that ended may be the one check (e) looks at (spec S13, criterion 14).
      host.historyChanged(() => { setup.recheck(); }),
      ...commands.register(),
      runsView,
      ...runsView.register(),
      // A run shown, started, ended, rerun or removed, a pin, a history change (spec S15, criterion 7).
      view.onDidChangeTreeData(runsView.refresh),
      view.onDidChangePins(runsView.refresh),
      host.historyChanged(runsView.refresh),
      ...reruns.register(),
      ...edits.register(),
      ...openers.register(),
      diffView,
      ...diffView.register(),
      ...tests.register(),
      ...marks.register(),
      ...lineActions.register(),
      ...mutateFiles.register(host.historyChanged),
      // The newest kept mutation run may have changed, such as with an imported run (#575 point 3).
      host.historyChanged(() => { marks.historyChanged(); }),
      ...reportTabs.register(),
      // «Mutate» on a history row or the panel's run (criterion 2).
      vscode.commands.registerCommand('testo.mutate', (row?: ListedRun) => {
        const runFolder = host.runFolderOf(row);
        return runFolder === undefined ? undefined : starter.start(runFolder, false);
      }),
    ],
    api: {
      showArchived: (dir) => commands.showArchived(dir),
      follow: (launch, title) => commands.follow(launch, title),
      rows: (row) => view.runRows(row),
      topRows: () => view.getChildren(),
      runRows: () => runsView.rows(),
      onDidChangeRunRows: runsView.onDidChangeTreeData,
      message: () => view.message(),
      visible: () => view.visible,
      openReport: (report) => reportTabs.open(report),
      marks,
      mutantDiff: () => diffView.current(),
      mutantDiffState: () => diffView.currentState(),
      checkSetup: async () => {
        await setup.refresh();
        return setup.checks();
      },
    },
    start: (runFolder, afterProfileRun, values) => starter.start(runFolder, afterProfileRun, values),
    runRemoved: (runFolder) => {
      view.runRemoved(runFolder);
      marks.historyChanged();
      mutateFiles.refresh();
    },
  };
}
