import { existsSync } from 'node:fs';
import * as path from 'node:path';
import * as vscode from 'vscode';
import { errorLine } from './discovery/discoveryLog';
import { loadPhpParser } from './discovery/phpParser';
import type { PanelState } from './panel/model/runModel';
import { PANEL_VIEW_ID, PanelView } from './panel/panelView';
import { nodeWithKey } from './testo/historyIndex';
import type { WrittenReport } from './testo/runManifest';
import { ReplayClock } from './testo/runReplay';
import { registerCoverageProfile, testItemsByKey } from './vscode/coverage';
import { NamedProfiles } from './vscode/profiles';
import { ConfigForm, defaultFolder } from './vscode/configForm';
import { CoveringTestsLens, registerCoveringTestsLens } from './vscode/coveringTestsLens';
import { DiscoveryChannel } from './vscode/discoveryChannel';
import { registerEditorHelpers } from './vscode/editorHelpers';
import { registerNewTestCommands } from './vscode/newTestCommands';
import { registerRunWithArguments, repeatWithArguments } from './vscode/runWithArguments';
import { TestoTaskProvider } from './vscode/testoTasks';
import { EditorRun, startRequest } from './vscode/editorRun';
import { registerGroupNameDiagnostics } from './vscode/groupNameDiagnostics';
import { History } from './vscode/history';
import { MutationArchive } from './testo/infection/archive';
import { MutationCommands, type StartedMutationRun } from './vscode/mutation/mutationCommands';
import { MutationDocuments } from './vscode/mutation/mutationDocuments';
import type { ListedRun } from './testo/runFolders';
import { latestReport, mutationCatalog } from './testo/infection/catalog';
import { MutationEdits } from './vscode/mutation/mutationEdits';
import { MutationOpeners } from './vscode/mutation/mutationOpeners';
import { MutationReruns } from './vscode/mutation/mutationReruns';
import { MutationStarter } from './vscode/mutation/mutationStarter';
import { MutationTests } from './vscode/mutation/mutationTests';
import { MutationLineActions } from './vscode/mutation/mutationLineActions';
import { MutationMarks } from './vscode/mutation/mutationMarks';
import { MutationsView } from './vscode/mutation/mutationsView';
import type { MutationViewRow } from './testo/infection/view';
import { HistoryLens } from './vscode/historyLens';
import { PhpLocator } from './vscode/phpLocator';
import { registerLaunchProvider, type LaunchHost } from './vscode/launchProvider';
import { ReportService } from './vscode/reports';
import { RUN_SCOPE_COMMAND, RunLensProvider } from './vscode/runLenses';
import { SuiteConfigs } from './vscode/suiteConfigs';
import { fanOut } from './testo/runObserver';
import type { RunScope } from './testo/runScope';
import { RunsInProgress } from './testo/runsInProgress';
import { TestRunner } from './vscode/testRunner';
import { affectsMinLogLevel, readMinLogLevel, readProfilesSetting, type ProfileValues } from './vscode/settings';
import { TestFileDecorations } from './vscode/testFileDecorations';
import { TestoGate } from './vscode/testoGate';
import { TestTree } from './vscode/testTree';

/** What the extension hands to its tests: the controller and tree it built. */
export interface TestoExtensionApi {
  readonly controller: vscode.TestController;
  readonly tree: TestTree;
  /** The Debug run profile, which runs a request under a PHP Debug session. */
  readonly debugProfile: vscode.TestRunProfile;
  /** The Coverage run profile, which fills VS Code's coverage view from Testo's reports. */
  readonly coverageProfile: vscode.TestRunProfile;
  /** The Mutation run profile: a coverage run, then mutation testing of each of its processes. */
  readonly mutationProfile: vscode.TestRunProfile;
  /** Settles once the first discovery of the workspace is done. */
  readonly discovered: Promise<void>;
  /** Runs a request the way the Run profile does, settling when the run ends. */
  run(request: vscode.TestRunRequest): Promise<void>;
  /** The latest run as the Testo panel shows it. */
  panelState(): PanelState;
  /** Hands [message] to the panel as if its webview had posted it. */
  panelMessage(message: unknown): void;
  /** The latest info and error lines of the «Testo» output channel. */
  discoveryLog(): readonly string[];
  /** The written reports of the latest ended run. */
  latestReports(): readonly WrittenReport[];
  /** The files whose editor title run menu offers Testo's Run and Debug. */
  editorTestFiles(): readonly string[];
  /** The Mutations view: shows a kept mutation run, and reads its rows and message. */
  readonly mutations: {
    showArchived(dir: string): boolean;
    /** Shows a started mutation run while it goes; settles once its end notice is answered. */
    follow(launch: StartedMutationRun, title: string): Promise<void>;
    rows(row?: MutationViewRow): MutationViewRow[];
    message(): string | undefined;
    /** The editor marks of the marked run (criteria 23, 24). */
    readonly marks: MutationMarks;
  };
  /** What the `testo` launch configurations of Run and Debug run with. */
  readonly launch: LaunchHost;
  /** The test run profiles of `testo.profiles`. */
  readonly namedProfiles: NamedProfiles;
  /** Fires when a run starts, before its first process. */
  readonly onDidStartRun: vscode.Event<void>;
  /** The «Testo Run Configurations» form. */
  readonly configForm: ConfigForm;
  /** The «T» badge of Testo test files in the Explorer. */
  readonly testFiles: TestFileDecorations;
}

/** What `activate` returns: whether the workspace is a Testo project yet, and the API once it is. */
export interface TestoExports {
  enabled(): boolean;
  /** Settles once the workspace is a Testo project and Testo has started in it. */
  readonly api: Promise<TestoExtensionApi>;
}

/**
 * Starts Testo in a Testo project. In another workspace, which a PHP file or a composer.json also activates, it builds
 * nothing and shows no Testo UI, and starts once a `testo.php` or Testo in Composer appears.
 */
export async function activate(context: vscode.ExtensionContext): Promise<TestoExports> {
  const gate = new TestoGate();
  context.subscriptions.push(gate);
  await gate.start();
  const api = gate.whenTesto.then(() => startTesto(context));
  context.subscriptions.push(
    ...registerLaunchProvider(() => (gate.isEnabled() ? api.then(async (started) => { await started.discovered; return started.launch; }) : undefined)),
  );
  // Nothing but the tests awaits [api]: without this handler a failed start would be an unhandled rejection.
  api.catch(() => undefined);
  return { enabled: () => gate.isEnabled(), api };
}

/** Starts Testo; a failure is told in the «Testo» output channel and an error message, and rejects. */
async function startTesto(context: vscode.ExtensionContext): Promise<TestoExtensionApi> {
  const log = new DiscoveryChannel();
  context.subscriptions.push(log);
  try {
    return await buildTesto(context, log);
  } catch (error) {
    const line = errorLine('Testo cannot start, so no test is discovered', error);
    log.error(line);
    void vscode.window.showErrorMessage(line);
    throw error;
  }
}

async function buildTesto(context: vscode.ExtensionContext, log: DiscoveryChannel): Promise<TestoExtensionApi> {
  const distDirectory = path.join(context.extensionPath, 'dist');
  const parser = await loadPhpParser({
    runtimeDirectory: distDirectory,
    grammar: path.join(distDirectory, 'tree-sitter-php.wasm'),
  });
  const controller = vscode.tests.createTestController('testo', 'Testo');
  const configs = new SuiteConfigs(parser, log);
  const testFiles = new TestFileDecorations(parser, configs);
  const tree = new TestTree(controller, parser, log, configs);
  const clock = new ReplayClock();
  const panel = new PanelView(context.extensionUri, tree, (path, action) => void reports.act(path, action), clock.now, (): ProfileValues | undefined => runner.shownProfile);
  panel.session.setMinLevel(readMinLogLevel());
  const mutationArchive = new MutationArchive();
  const reports = new ReportService(context.storageUri ?? context.globalStorageUri, log, (buttons) => {
    panel.session.reports(buttons);
  }, (folder) => mutationArchive.busy(folder), (folder) => {
    if (!mutationArchive.deleteRunIfSafe(folder)) {
      throw new Error('a mutation run of it may still be going');
    }
    mutations.runRemoved(folder);
    mutationMarks.refresh();
  });
  const inProgress = new RunsInProgress();
  const phpLocator = new PhpLocator(log);
  const runner = new TestRunner(controller, tree, fanOut([panel.session, inProgress.observer]), reports, undefined, phpLocator);
  const runProfile = controller.createRunProfile('Run', vscode.TestRunProfileKind.Run, (request, token) => runner.run(request, token), true);
  const debugProfile = controller.createRunProfile(
    'Debug',
    vscode.TestRunProfileKind.Debug,
    (request, token) => runner.debug(request, token),
    true,
  );
  const coverageProfile = registerCoverageProfile(controller, runner);
  const mutationProfile = registerCoverageProfile(controller, runner, true);
  const namedProfiles = new NamedProfiles(controller, runner);
  namedProfiles.refresh();
  const configForm = new ConfigForm(context.extensionUri, controller, tree, namedProfiles, runProfile);
  namedProfiles.configure = (name) => { configForm.open({ profile: name }); };
  for (const builtIn of [runProfile, debugProfile, coverageProfile, mutationProfile]) {
    builtIn.configureHandler = () => { configForm.open(); };
  }
  const coveringTests = new CoveringTestsLens(parser);
  const history = new History(reports, panel, clock, tree, new Map([
    ['run', (request, token) => runner.run(request, token)],
    ['debug', (request, token) => runner.debug(request, token)],
    ['coverage', (request, token) => runner.coverage(request, token)],
    ['mutation', (request, token) => runner.mutation(request, token)],
  ]), (folder, scope) => (scope.kind === 'arguments' ? repeatWithArguments(folder, scope.arguments) : runner.runScope(folder, scope)), () => inProgress.any, (run) =>
    latestReport(mutationCatalog([run], mutationArchive), run.id, existsSync) !== undefined);
  const historyLens = new HistoryLens(history, tree, (keys, folders) => {
    const nodes = panel.session.state().nodes;
    const node = keys.map((key) => nodeWithKey(nodes, key, folders)).find((each) => each !== undefined);
    if (node !== undefined) {
      panel.session.select(node);
    }
  });
  const mutationDocuments = new MutationDocuments();
  const statusIcons = vscode.Uri.joinPath(context.extensionUri, 'media', 'panel', 'icons');
  const workspaceRoots = (): string[] => (vscode.workspace.workspaceFolders ?? []).map((folder) => folder.uri.fsPath);
  const mutations = new MutationsView(context.workspaceState, statusIcons, workspaceRoots);
  mutations.parser = parser;
  const mutationCommands = new MutationCommands(mutations, mutationArchive, () => reports.history.list(), (row) => history.runFolderOf(row));
  mutationCommands.runEnded = () => { history.mutationRunEnded(); };
  history.namedRunner = (name, kind) => {
    const named = namedProfiles.find(name, kind);
    return named === undefined ? undefined : async (request, token) => { await named.runHandler(request, token); };
  };
  mutationCommands.openOptions = (target) => { configForm.open(target); };
  mutationCommands.optionsFallback = defaultFolder;
  mutationCommands.optionsProfiles = () => namedProfiles.list.map((profile) => profile.name);
  const mutationStarter = new MutationStarter(mutationArchive, mutationCommands, phpLocator);
  const mutationReruns = new MutationReruns(mutations, mutationStarter);
  mutationCommands.stopRerun = (dir) => mutationReruns.stop(dir);
  const mutationEdits = new MutationEdits(mutations, (mutant) => mutations.localPath(mutant.file), parser);
  const mutationTests = new MutationTests(mutations, coverageProfile, () =>
    testItemsByKey(tree, new Set((vscode.workspace.workspaceFolders ?? []).map((folder) => folder.uri.fsPath))),
  );
  mutationStarter.namedProfiles = () => namedProfiles.list;
  const mutationMarks = new MutationMarks(mutations, context.globalState, statusIcons, () => mutationCatalog(reports.history.list(), mutationArchive), (dir) => mutationArchive.load(dir), workspaceRoots);
  const lineActions = new MutationLineActions(mutationMarks, mutations, (dir) => mutationCommands.showArchived(dir), mutationReruns, mutationEdits, parser);
  runner.mutationRunEnded = (runFolder, values) => void mutationStarter.start(runFolder, true, values);
  controller.refreshHandler = () => tree.discoverAll();
  const editorRun = new EditorRun(tree, runner);
  tree.watch();
  context.subscriptions.push(
    controller,
    tree,
    configs,
    testFiles,
    vscode.window.registerFileDecorationProvider(testFiles),
    editorRun,
    { dispose: () => { parser.delete(); } },
    reports,
    vscode.commands.registerCommand('testo.refresh', () => tree.discoverAll()),
    vscode.commands.registerCommand('testo.openReport', () => reports.openLatest()),
    vscode.commands.registerCommand('testo.runPath', (clicked?: vscode.Uri, selected?: vscode.Uri[]) =>
      runPaths(runner, tree, selected ?? (clicked === undefined ? [] : [clicked])),
    ),
    vscode.languages.registerCodeLensProvider({ language: 'php', scheme: 'file' }, new RunLensProvider(parser, configs)),
    vscode.commands.registerCommand(RUN_SCOPE_COMMAND, (folderUri: vscode.Uri, scope: RunScope) => {
      const folder = vscode.workspace.getWorkspaceFolder(folderUri);
      return folder === undefined ? undefined : runner.runScope(folder, scope);
    }),
    registerRunWithArguments(context.workspaceState, (folder, scope) => runner.runScope(folder, scope)),
    vscode.tasks.registerTaskProvider('testo', new TestoTaskProvider(phpLocator)),
    vscode.window.registerTreeDataProvider('testo.actions', new EmptyView()),
    vscode.window.registerWebviewViewProvider(PANEL_VIEW_ID, panel),
    namedProfiles,
    configForm,
    vscode.commands.registerCommand('testo.editRunConfigurations', () => { configForm.open(); }),
    vscode.workspace.onDidChangeConfiguration((event) => {
      if (affectsMinLogLevel(event)) {
        panel.session.setMinLevel(readMinLogLevel());
      }
      if (event.affectsConfiguration('testo.profiles')) {
        namedProfiles.refresh();
      }
    }),
    vscode.commands.registerCommand('testo.panel.expandAll', () => { panel.session.expandAll(); }),
    vscode.commands.registerCommand('testo.panel.collapseAll', () => { panel.session.collapseAll(); }),
    ...registerGroupNameDiagnostics(parser),
    ...registerEditorHelpers(parser, (path) => configs.rulesFor(path)),
    ...registerNewTestCommands(parser, (path) => configs.rulesFor(path)),
    ...registerCoveringTestsLens(coveringTests, coverageProfile, (id) => tree.itemById(id)),
    history,
    ...history.register(),
    mutationDocuments.register(),
    mutations,
    ...mutations.register(),
    ...mutationCommands.register(),
    ...mutationReruns.register(),
    ...mutationEdits.register(),
    ...new MutationOpeners(mutations, mutationDocuments).register(),
    ...mutationTests.register(),
    ...mutationMarks.register(),
    ...lineActions.register(),
    vscode.commands.registerCommand('testo.mutate', (row?: ListedRun) => {
      const runFolder = history.runFolderOf(row);
      return runFolder === undefined ? undefined : mutationStarter.start(runFolder, false);
    }),
    historyLens,
    ...historyLens.register(),
    runner.coverageStore.onDidAddPerTest(({ run, startedAt, files }) => {
      coveringTests.record(run, startedAt, files);
    }),
  );
  const discovered = tree.discoverAll();
  return {
    controller,
    tree,
    debugProfile,
    coverageProfile,
    mutationProfile,
    discovered,
    run: (request) => startRequest(runner, request),
    panelState: () => panel.session.state(),
    panelMessage: (message) => { panel.receive(message); },
    discoveryLog: () => log.lines(),
    latestReports: () => reports.latestReports(),
    editorTestFiles: () => editorRun.testFiles(),
    mutations: {
      showArchived: (dir) => mutationCommands.showArchived(dir),
      follow: (launch, title) => mutationCommands.follow(launch, title),
      rows: (row) => mutations.getChildren(row),
      message: () => mutations.message(),
      marks: mutationMarks,
    },
    launch: {
      tree,
      profileFor: (kind, name) =>
        name === undefined ? { run: runProfile, debug: debugProfile, coverage: coverageProfile }[kind] : namedProfiles.find(name, kind),
      profiles: () => readProfilesSetting().profiles,
    },
    namedProfiles,
    onDidStartRun: reports.onDidStartRun,
    configForm,
    testFiles,
  };
}

/** Runs the tests in files and directories picked in the Explorer. */
async function runPaths(runner: TestRunner, tree: TestTree, uris: readonly vscode.Uri[]): Promise<void> {
  const items = uris.flatMap((uri) => tree.itemsUnder(uri));
  if (items.length === 0) {
    void vscode.window.showInformationMessage('No Testo tests found there.');
    return;
  }
  await startRequest(runner, new vscode.TestRunRequest(items));
}

/** The Testo side bar view shows only its welcome text, which links to the Test Explorer. */
class EmptyView implements vscode.TreeDataProvider<never> {
  getTreeItem(element: never): vscode.TreeItem {
    return element;
  }

  getChildren(): never[] {
    return [];
  }
}

export function deactivate(): void {
  // Everything is released through the extension context's subscriptions.
}
