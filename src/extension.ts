import { existsSync } from 'node:fs';
import * as path from 'node:path';
import * as vscode from 'vscode';
import { errorLine } from './discovery/discoveryLog';
import { loadPhpParser } from './discovery/phpParser';
import type { PanelState } from './panel/model/runModel';
import { PANEL_VIEW_ID, PanelView, RESULTS_VIEW_ID } from './panel/panelView';
import { nodeWithKey } from './testo/historyIndex';
import type { WrittenReport } from './testo/runManifest';
import { ReplayClock } from './testo/runReplay';
import { registerCoverageProfile, testItemsByKey } from './vscode/coverage';
import { NamedProfiles } from './vscode/profiles';
import { RunPresets } from './vscode/runPresets';
import { ConfigForm, defaultFolder, groupNames } from './vscode/configForm';
import { CoveringTestsLens, registerCoveringTestsLens } from './vscode/coveringTestsLens';
import { registerResultsMenu } from './vscode/resultsMenu';
import { registerRunAll } from './vscode/runAll';
import { registerSwitchedLens } from './vscode/lensSwitch';
import { DiscoveryChannel } from './vscode/discoveryChannel';
import { registerConfigPaths } from './vscode/configPaths';
import { registerEditorHelpers } from './vscode/editorHelpers';
import { registerNewTestCommands } from './vscode/newTestCommands';
import { registerRunWithArguments, repeatWithArguments } from './vscode/runWithArguments';
import { TestoTaskProvider } from './vscode/testoTasks';
import { EditorRun, startRequest } from './vscode/editorRun';
import { runWithProfile } from './vscode/profileRuns';
import { registerGroupNameDiagnostics } from './vscode/groupNameDiagnostics';
import { History } from './vscode/history';
import { MutationArchive } from './testo/infection/archive';
import { latestReport, mutationCatalog } from './testo/infection/catalog';
import { registerMutations, type MutationsApi } from './vscode/mutation/registerMutations';
import { HistoryLens } from './vscode/historyLens';
import { PhpLocator } from './vscode/phpLocator';
import { INFECTION_OPTIONS_VIEW_ID, InfectionOptionsView } from './vscode/infectionOptionsView';
import { SETTINGS_VIEW_ID, SettingsView } from './vscode/settingsView';
import { registerLaunchProvider, type LaunchHost } from './vscode/launchProvider';
import { ReportService } from './vscode/reports';
import { RUN_SCOPE_COMMAND, RunLensProvider } from './vscode/runLenses';
import { SuiteConfigs } from './vscode/suiteConfigs';
import { fanOut } from './testo/runObserver';
import type { ProfileKind } from './testo/profiles';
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
  /** Whether the sidebar's Tests view and the bottom «Testo Channels» view are visible now (S22 criteria 1, 2). */
  runViewsVisible(): { readonly tests: boolean; readonly output: boolean };
  /** The latest info and error lines of the «Testo» output channel. */
  discoveryLog(): readonly string[];
  /** The written reports of the latest ended run. */
  latestReports(): readonly WrittenReport[];
  /** The files whose editor title run menu offers Testo's Run and Debug. */
  editorTestFiles(): readonly string[];
  /** The Mutations view: shows a kept mutation run, and reads its rows and message. */
  readonly mutations: MutationsApi;
  /** What the `testo` launch configurations of Run and Debug run with. */
  readonly launch: LaunchHost;
  /** The test run profiles of `testo.profiles`. */
  readonly namedProfiles: NamedProfiles;
  /** The `.run.xml` presets, their test run profiles and the active preset of each folder. */
  readonly runPresets: RunPresets;
  /** Settles once the presets of every folder were first read. */
  readonly presetsFound: Promise<void>;
  /** Fires when a run starts, before its first process. */
  readonly onDidStartRun: vscode.Event<void>;
  /** The «Testo Run Configurations» form. */
  readonly configForm: ConfigForm;
  /** The «T» badge of Testo test files in the Explorer. */
  readonly testFiles: TestFileDecorations;
  /** The Settings view of the Testo sidebar. */
  readonly settingsView: SettingsView;
  /** «Infection Options» of the Mutations container. */
  readonly infectionOptions: InfectionOptionsView;
  /** The ids of the runs selected in «History». */
  historySelection(): readonly string[];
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
  context.subscriptions.push(tree.onDidChangeFiles(() => { panel.session.itemsChanged(); }));
  const mutationArchive = new MutationArchive();
  const reports = new ReportService(context.storageUri ?? context.globalStorageUri, log, (buttons) => {
    panel.session.reports(buttons);
  }, (folder) => mutationArchive.busy(folder), (folder) => {
    if (!mutationArchive.deleteRunIfSafe(folder)) {
      throw new Error('a mutation run of it may still be going');
    }
    mutations.runRemoved(folder);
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
  const runPresets = new RunPresets(controller, runner, tree, context.workspaceState, () => namedProfiles.list.map((profile) => profile.name));
  runner.activePreset = (folder) => runPresets.active(folder);
  const profileCatalog = {
    get list() {
      return [...namedProfiles.list, ...runPresets.profiles()];
    },
    find: (name: string, kind: ProfileKind) => namedProfiles.find(name, kind) ?? runPresets.find(name, kind),
  };
  const folderNames = {
    of: (folder: vscode.WorkspaceFolder) => ({ suites: configs.of(folder).suiteNames, types: tree.runTypesUnder(folder.uri) }),
    onDidChange: configs.onDidClear,
  };
  const configForm = new ConfigForm(context.extensionUri, controller, tree, namedProfiles, runProfile, folderNames);
  const settingsView = new SettingsView(context.extensionUri, phpLocator, (folder) => { configForm.open({ folder }); }, runPresets, {
    groups: () => groupNames(controller),
    suites: (folder) => folderNames.of(folder).suites,
    types: (folder) => folderNames.of(folder).types,
    changes: [tree.onDidChangeFiles, folderNames.onDidChange],
  });
  const infectionOptions = new InfectionOptionsView(context.extensionUri, (folder) => { configForm.open({ folder }); }, runPresets);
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
  ]), (folder, scope, presets, kind) =>
    scope.kind === 'arguments' ? repeatWithArguments(folder, scope.arguments, kind) : runner.runScope(folder, scope, presets === undefined ? undefined : runPresets.presetOf(presets), kind), () => inProgress.any, (run) =>
    latestReport(mutationCatalog([run], mutationArchive), run.id, existsSync) !== undefined);
  const historyLens = new HistoryLens(history, tree, (keys, folders) => {
    const nodes = panel.session.state().nodes;
    const node = keys.map((key) => nodeWithKey(nodes, key, folders)).find((each) => each !== undefined);
    if (node !== undefined) {
      panel.session.select(node);
    }
  });
  history.namedRunner = (name, kind) => {
    const named = profileCatalog.find(name, kind);
    return named === undefined ? undefined : async (request, token) => { await named.runHandler(request, token); };
  };
  history.presetRunner = (presets, kind) => runPresets.builtInRunner(presets, kind);
  const mutations = registerMutations({
    context,
    parser,
    archive: mutationArchive,
    phpLocator,
    runs: () => reports.history.list(),
    runFolderOf: (row) => history.runFolderOf(row),
    revealTestRun: (id) => history.revealRun(id),
    historyChanged: history.onDidChangeTreeData,
    runEnded: () => { history.mutationRunEnded(); },
    openOptions: (target) => { configForm.open(target); },
    optionsFallback: defaultFolder,
    namedProfiles: () => namedProfiles.list,
    recordedProfiles: () => profileCatalog.list,
    presetRun: (folder, relativePath) => runPresets.presetRun(folder, relativePath),
    coverageProfile,
    mutationProfile,
    testItemsByKey: () => testItemsByKey(tree, new Set((vscode.workspace.workspaceFolders ?? []).map((folder) => folder.uri.fsPath))),
  });
  runner.mutationRunEnded = (runFolder, valuesOf) => void mutations.start(runFolder, true, (folder) => ({ settings: valuesOf(folder) }));
  controller.refreshHandler = () => tree.discoverAll();
  const editorRun = new EditorRun(tree, runner, coverageProfile);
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
      runPaths(tree, selected ?? (clicked === undefined ? [] : [clicked]), (items) => startRequest(runner, new vscode.TestRunRequest(items))),
    ),
    vscode.commands.registerCommand('testo.coveragePath', (clicked?: vscode.Uri, selected?: vscode.Uri[]) =>
      runPaths(tree, selected ?? (clicked === undefined ? [] : [clicked]), (items) => runWithProfile(coverageProfile, items)),
    ),
    ...registerSwitchedLens(new RunLensProvider(parser, configs), 'codeLens.run'),
    vscode.commands.registerCommand(RUN_SCOPE_COMMAND, (folderUri: vscode.Uri, scope: RunScope) => {
      const folder = vscode.workspace.getWorkspaceFolder(folderUri);
      return folder === undefined ? undefined : runner.runScope(folder, scope);
    }),
    registerRunWithArguments(context.workspaceState, (folder, scope, kind) => runner.runScope(folder, scope, undefined, kind)),
    vscode.tasks.registerTaskProvider('testo', new TestoTaskProvider(phpLocator)),
    vscode.window.registerWebviewViewProvider(RESULTS_VIEW_ID, panel.tests),
    vscode.window.registerWebviewViewProvider(PANEL_VIEW_ID, panel.output),
    namedProfiles,
    runPresets,
    configForm,
    vscode.commands.registerCommand('testo.editRunConfigurations', () => { configForm.open(); }),
    settingsView,
    vscode.window.registerWebviewViewProvider(SETTINGS_VIEW_ID, settingsView),
    infectionOptions,
    vscode.window.registerWebviewViewProvider(INFECTION_OPTIONS_VIEW_ID, infectionOptions),
    vscode.workspace.onDidChangeConfiguration((event) => {
      if (affectsMinLogLevel(event)) {
        panel.session.setMinLevel(readMinLogLevel());
      }
      if (event.affectsConfiguration('testo.profiles')) {
        namedProfiles.refresh();
        runPresets.relabel();
      }
    }),
    vscode.commands.registerCommand('testo.panel.expandAll', () => { panel.session.expandAll(); }),
    vscode.commands.registerCommand('testo.panel.collapseAll', () => { panel.session.collapseAll(); }),
    ...registerGroupNameDiagnostics(parser),
    ...registerConfigPaths(parser),
    ...registerEditorHelpers(parser, (path) => configs.rulesFor(path), (document) => groupNames(controller, vscode.workspace.getWorkspaceFolder(document.uri)), () => tree.symbols()),
    ...registerNewTestCommands(parser, (path) => configs.rulesFor(path)),
    ...registerCoveringTestsLens(coveringTests, coverageProfile, (id) => tree.itemById(id)),
    ...registerResultsMenu(panel, tree, { run: runProfile, debug: debugProfile, coverage: coverageProfile, mutation: mutationProfile }, profileCatalog, () => { configForm.open(); }),
    ...registerRunAll({ run: runProfile, debug: debugProfile, coverage: coverageProfile, mutation: mutationProfile }, profileCatalog, () => { configForm.open(); }),
    history,
    ...history.register(),
    ...mutations.disposables,
    historyLens,
    ...historyLens.register(),
    runner.coverageStore.onDidAddPerTest(({ run, startedAt, files }) => {
      coveringTests.record(run, startedAt, files);
    }),
  );
  const discovered = tree.discoverAll();
  const presetsFound = runPresets.start();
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
    runViewsVisible: () => ({ tests: panel.tests.visible, output: panel.output.visible }),
    discoveryLog: () => log.lines(),
    latestReports: () => reports.latestReports(),
    editorTestFiles: () => editorRun.testFiles(),
    mutations: mutations.api,
    launch: {
      tree,
      profileFor: (kind, name) =>
        name === undefined ? { run: runProfile, debug: debugProfile, coverage: coverageProfile }[kind] : profileCatalog.find(name, kind),
      profiles: () => readProfilesSetting().profiles,
    },
    namedProfiles,
    runPresets,
    presetsFound,
    onDidStartRun: reports.onDidStartRun,
    configForm,
    testFiles,
    settingsView,
    infectionOptions,
    historySelection: () => history.selectedIds(),
  };
}

/** Runs the tests in files and directories picked in the Explorer with [start]. */
async function runPaths(tree: TestTree, uris: readonly vscode.Uri[], start: (items: vscode.TestItem[]) => Promise<void>): Promise<void> {
  const items = uris.flatMap((uri) => tree.itemsUnder(uri));
  if (items.length === 0) {
    void vscode.window.showInformationMessage('No Testo tests found there.');
    return;
  }
  await start(items);
}

export function deactivate(): void {
  // Everything is released through the extension context's subscriptions.
}
