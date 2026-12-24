import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import * as vscode from 'vscode';
import type { CoverageSettings } from '../coverage/settings';
import { buildInvocations, processArguments } from '../testo/commandLine';
import { mutationCoverageFormats, mutationRunnerOptions, planRefusal } from '../testo/infection/mutationProfile';
import { applyProfile, baseEnvironment, processLaunch } from '../testo/profileRun';
import type { TestoProfile } from '../testo/profiles';
import { containerCwdWarning, debugRefusal, prefixStartError, probeCommand, processCommand } from '../testo/containerCommand';
import { installedTestoVersion } from '../testo/installedVersion';
import type { HistoryProfile } from '../testo/retention';
import { scopeRequest } from '../testo/repeatRequest';
import { locationKey, runLabel } from '../testo/runArchive';
import type { RunRequest } from '../testo/runManifest';
import { debugPhpOptions, debugSessionConfiguration } from '../testo/debugLaunch';
import { DebugRunLock, eitherStop, runDebug, StartedTests, type DebugRunEnd, type StopToken } from '../testo/debugRun';
import type { TestLocation } from '../testo/locationHint';
import { folderProblem, PathMapper } from '../testo/pathMapping';
import { scopeInContainer, scopeInvocation, scopeLabel, scopeTitle, type RunScope } from '../testo/runScope';
import { SettingNotices } from '../testo/settingNotices';
import { nodeStagingFs, outputFolder, RunStaging } from '../testo/staging';
import { checkXdebug } from '../testo/xdebugCheck';
import { selectTests, withoutCovered } from '../testo/selection';
import { distinctTargets, type CopyOutcomes } from '../testo/abstractRuns';
import { copyOutcomes, reportAbstract, runTargets } from './abstractOutcomes';
import type { ReportRun, ReportService } from './reports';
import { CoverageJob, CoverageStore } from './coverage';
import { PhpLocator } from './phpLocator';
import { runPathsOf } from './runPaths';
import { RunSession } from './runSession';
import { runProcess, stopInContainer, type ProcessSpec } from '../testo/testoProcess';
import { fanOut, silentObserver, type RunObserver } from '../testo/runObserver';
import { phpDebugInstalled, showDebugError, startDebugSession } from './debugSession';
import { readDebugPort, readSettings, type ProfileValues, type TestoSettings } from './settings';
import type { TestTree } from './testTree';

const WINDOWS_HOST = process.platform === 'win32';

/** Runs Testo for a Test Explorer request and reports what it says back onto the tree. */
export class TestRunner {
  private readonly settingNotices = new SettingNotices();
  /** The coverage of the runs of the Coverage profile, for VS Code's detailed coverage. */
  readonly coverageStore = new CoverageStore();

  /** The run-time keys of the named profile of the latest run that began; the panel maps its paths with them. */
  shownProfile: ProfileValues | undefined;

  /** Hears of the run folder of each ended run of the Mutation profile, and whether it was stopped. */
  mutationRunEnded: ((runFolder: string, stopped: boolean) => void) | undefined;

  constructor(
    private readonly controller: vscode.TestController,
    private readonly tree: TestTree,
    private readonly observer: RunObserver = silentObserver,
    private readonly reports?: ReportService,
    /** Lets one debug run in at a time; given only by tests. */
    private readonly debugLock: DebugRunLock = new DebugRunLock(),
    private readonly phpLocator: PhpLocator = new PhpLocator(),
  ) {}

  /** Runs [request]; under a named [profile], with its filter and run-time keys (spec S11, criterion 7). */
  async run(request: vscode.TestRunRequest, token: vscode.CancellationToken, profile?: TestoProfile): Promise<void> {
    await this.runJob(this.startJob(request, undefined, undefined, profile), token);
  }

  /** Runs [scope] from a CodeLens in one Testo process of [folder], under a test run of its own (spec S2, 29–31). */
  async runScope(folder: vscode.WorkspaceFolder, scope: RunScope): Promise<void> {
    const started = this.startJob(new vscode.TestRunRequest(), undefined, scopeTitle(scope));
    const job: RunJob = { ...started, byFolder: new Map([[folder, undefined]]), scope };
    await this.runJob(job, job.run.token);
  }

  private async runJob(job: RunJob, token: vscode.CancellationToken): Promise<void> {
    const stop = eitherStop(token, job.run.token);
    this.begin(job);
    try {
      await this.runFolders(job, stop);
    } finally {
      this.endJob(job, stop.isCancellationRequested);
    }
  }

  /** Runs a request with coverage and adds the coverage of Testo's reports to the run (spec S6). */
  async coverage(request: vscode.TestRunRequest, token: vscode.CancellationToken, profile?: TestoProfile): Promise<void> {
    await this.coverageJob(this.startJob(request, undefined, undefined, profile), token);
  }

  /**
   * Runs [request] as a coverage run that writes the reports Infection reads, refused before any process when a folder
   * would get more than one; once it ended, [mutationRunEnded] hears of its run folder (spec S9, criterion 1).
   */
  async mutation(request: vscode.TestRunRequest, token: vscode.CancellationToken, profile?: TestoProfile): Promise<void> {
    const job: RunJob = { ...this.startJob(request, undefined, undefined, profile), mutation: true };
    const counts = [...job.byFolder].map(([folder, targets]) => this.planOf(job, folder, targets).profiled.processes.length);
    if (this.refused(job, planRefusal(counts))) {
      return;
    }
    const stopped = await this.coverageJob(job, token);
    const folder = job.reports?.path;
    if (folder !== undefined) {
      this.mutationRunEnded?.(folder, stopped);
    }
  }

  /** Runs [job] with coverage; true when it was stopped. */
  private async coverageJob(job: RunJob, token: vscode.CancellationToken): Promise<boolean> {
    const adjust = job.mutation ? (settings: CoverageSettings): CoverageSettings => ({ ...settings, formats: mutationCoverageFormats(settings.formats) }) : undefined;
    job.coverage = new CoverageJob(job.run, this.coverageStore, job.observer, Date.now(), this.tree, job.profile?.settings, adjust);
    const stop = eitherStop(token, job.run.token);
    this.begin(job);
    try {
      await this.runFolders(job, stop);
      await job.coverage.finish(stop);
    } finally {
      this.endJob(job, stop.isCancellationRequested);
    }
    return stop.isCancellationRequested;
  }

  /** The `testo.commandPrefix` of each folder of [job]. */
  private prefixesOf(job: RunJob): (readonly string[])[] {
    return [...job.byFolder.keys()].map((folder) => readSettings(folder.uri, job.profile?.settings).commandPrefix);
  }

  /** Ends [job] before it starts any process when [refusal] says why it must not run (S10 criterion 22). */
  private refused(job: RunJob, refusal: string | undefined): boolean {
    if (refusal === undefined) {
      return false;
    }
    job.run.appendOutput(`${refusal}\r\n`);
    void vscode.window.showErrorMessage(refusal);
    this.endJob(job, true);
    return true;
  }

  /** Runs a request under one PHP Debug session that Xdebug in every Testo process connects to. */
  async debug(request: vscode.TestRunRequest, token: vscode.CancellationToken, profile?: TestoProfile): Promise<void> {
    const port = readDebugPort();
    const job = this.startJob(request, port, undefined, profile);
    if (this.refused(job, debugRefusal(this.prefixesOf(job)))) {
      return;
    }
    let end: DebugRunEnd = 'cancelled';
    try {
      end = await runDebug({
        cancel: eitherStop(token, job.run.token),
        lock: this.debugLock,
        // A run refused as busy must not reset the views or the reports of the debug run in progress.
        begin: () => {
          this.begin(job);
        },
        port,
        interpreters: await Promise.all(
          [...job.byFolder.keys()].map(async (folder) => {
            const settings = readSettings(folder.uri, job.profile?.settings);
            return { php: await this.phpLocator.binaryOf(folder, settings), phpOptions: settings.phpOptions, env: settings.env };
          }),
        ),
        phpDebugInstalled,
        checkXdebug: (target) =>
          checkXdebug(target.php, target.phpOptions, Object.keys(target.env).length === 0 ? undefined : baseEnvironment(process.env, target.env, WINDOWS_HOST)),
        showError: (message, offersPhpDebug) => {
          job.run.appendOutput(`${message}\r\n`);
          showDebugError(message, offersPhpDebug);
        },
        startSession: () => startDebugSession(debugSessionConfiguration(randomUUID(), port), job.run),
        runProcesses: (stop) => this.runFolders(job, stop),
        markStopped: (message) => {
          for (const item of job.started.pending()) {
            job.run.errored(item, new vscode.TestMessage(message));
            job.copies.record(item.id, 'errored');
          }
        },
      });
    } finally {
      this.endJob(job, end !== 'finished');
    }
  }

  private startJob(request: vscode.TestRunRequest, debugPort: number | undefined, name?: string, profile?: TestoProfile): RunJob {
    const items = this.itemsToRun(request);
    return {
      request,
      run: this.controller.createTestRun(request, name),
      byFolder: this.targetsByFolder(items),
      started: new StartedTests(),
      copies: copyOutcomes(this.tree, items ?? this.tree.roots()),
      processes: { next: 0 },
      reports: undefined,
      ...listening(this.observer),
      began: false,
      staging: new RunStaging(String(Date.now()), nodeStagingFs),
      ...(debugPort === undefined ? {} : { debugPort }),
      ...(profile === undefined ? {} : { profile }),
    };
  }

  /** The run begins: its reports folder is made and the views hear of it. */
  private begin(job: RunJob): void {
    const folders = [...job.byFolder.keys()].map((folder) => folder.uri.fsPath);
    job.reports = this.reports?.startRun({
      profile: profileOf(job),
      folders,
      ...this.recordedRequest(job),
      versions: { extension: EXTENSION_VERSION, ...testoVersion([...job.byFolder.keys()], job.profile?.settings) },
    });
    if (job.reports !== undefined) {
      job.staging = new RunStaging(job.reports.id, nodeStagingFs);
    }
    job.began = true;
    this.shownProfile = job.profile?.settings;
    if (job.reports !== undefined) {
      job.listeners.push(job.reports.recording);
    }
    job.observer.runStarted(folders);
  }

  /** The label and request `run.json` records: a CodeLens run records its scope (S7 0.6, criteria 2, 17). */
  private recordedRequest(job: RunJob): { label: string; request: RunRequest } {
    const [folder] = job.byFolder.keys();
    if (job.scope !== undefined && folder !== undefined) {
      return { label: scopeLabel(job.scope), request: scopeRequest(job.scope, { name: folder.name, path: folder.uri.fsPath }) };
    }
    return { label: runLabel(job.request.include?.map((item) => item.label)), request: this.requestKeys(job.request) };
  }

  /** The location keys of the items [request] includes and excludes (S7 criteria 2, 4). */
  private requestKeys(request: vscode.TestRunRequest): RunRequest {
    if (request.include === undefined && (request.exclude ?? []).length === 0) {
      return 'all';
    }
    return { include: this.keysOf(request.include ?? []), exclude: this.keysOf(request.exclude ?? []) };
  }

  /** The location keys of [items], leaving out those with no location or workspace folder. */
  private keysOf(items: readonly vscode.TestItem[]): string[] {
    return items.flatMap((item) => {
      const location = this.tree.locationOf(item);
      // The folder of the location, not of the item: a copy of an abstract test is declared in another file.
      const folder = location === undefined ? undefined : vscode.workspace.getWorkspaceFolder(vscode.Uri.file(location.path));
      return location === undefined || folder === undefined ? [] : [locationKey(folder.name, folder.uri.fsPath, location)];
    });
  }

  private endJob(job: RunJob, stopped: boolean): void {
    for (const line of job.reports?.end(stopped) ?? []) {
      job.run.appendOutput(`${line.text}\r\n`);
      job.observer.notice(line.folder, line.text, false);
    }
    reportAbstract(job.run, this.tree, job.copies);
    job.run.end();
    if (job.began) {
      job.observer.runEnded(stopped);
    }
    job.reports?.close(this.keysOf(job.started.all()));
  }

  private async runFolders(job: RunJob, stop: StopToken): Promise<void> {
    for (const [folder, targets] of job.byFolder) {
      if (stop.isCancellationRequested) {
        return;
      }
      await this.runFolder(job, folder, targets, stop);
    }
  }

  /** The fewest items that run what [request] asks for; undefined: everything. */
  private itemsToRun(request: vscode.TestRunRequest): vscode.TestItem[] | undefined {
    const excluded = new Set(request.exclude ?? []);
    if (request.include === undefined && excluded.size === 0) {
      return undefined;
    }
    const requested = withoutCovered(request.include ?? this.tree.roots(), (item) => item.parent);
    return excluded.size === 0 ? requested : selectTests(requested, excluded, (item) => this.tree.childrenOf(item));
  }

  /**
   * The locations of [items] by workspace folder, each test once; undefined [items] run every folder whole. A
   * location's folder is that of its own file: a copy of an abstract test may lie in another folder than the item.
   */
  private targetsByFolder(items: readonly vscode.TestItem[] | undefined): Map<vscode.WorkspaceFolder, TestLocation[] | undefined> {
    const byFolder = new Map<vscode.WorkspaceFolder, TestLocation[] | undefined>();
    if (items === undefined) {
      for (const folder of vscode.workspace.workspaceFolders ?? []) {
        byFolder.set(folder, undefined);
      }
      return byFolder;
    }
    const targets = items.flatMap((item) => {
      const location = this.tree.locationOf(item);
      return location === undefined ? [] : runTargets(this.tree, item, location);
    });
    for (const target of distinctTargets(targets)) {
      const folder = vscode.workspace.getWorkspaceFolder(vscode.Uri.file(target.path));
      if (folder !== undefined) {
        byFolder.set(folder, [...(byFolder.get(folder) ?? []), target]);
      }
    }
    return byFolder;
  }

  private async runFolder(
    job: RunJob,
    folder: vscode.WorkspaceFolder,
    targets: TestLocation[] | undefined,
    token: StopToken,
  ): Promise<void> {
    const { run } = job;
    const { settings, executable, cwd, mapper, invocations, profiled } = this.planOf(job, folder, targets);
    const php = await this.phpLocator.binaryOf(folder, settings);
    const prefix = settings.commandPrefix;
    this.warnAboutSettings(job, folder, settings, mapper);
    const problem = folderProblem({ mapper, prefixed: prefix.length > 0, windowsHost: WINDOWS_HOST, cwd, script: executable });
    if (problem !== undefined) {
      this.tell(job, folder, problem, 'error');
      return;
    }
    const skipped = [...invocations.outside.map((outside) => `Skipped ${outside}: it is outside the working directory ${cwd}.`), ...profiled.skipped];
    for (const notice of skipped) {
      run.appendOutput(`${notice}\r\n`);
      job.observer.notice(folder.uri.fsPath, notice, false);
    }
    if (!existsSync(executable)) {
      const message = `Testo is not found at ${executable}. Install testo/testo with Composer or set testo.executable.`;
      run.appendOutput(`${message}\r\n`);
      job.observer.notice(folder.uri.fsPath, message, true);
      void vscode.window.showErrorMessage(message);
      return;
    }
    const environment = baseEnvironment(process.env, settings.env, WINDOWS_HOST);
    const probe = {
      ...probeCommand(prefix, php, mapper.toContainer(cwd), settings.phpOptions, settings.env),
      ...(prefix.length > 0 || Object.keys(settings.env).length === 0 ? {} : { environment }),
    };
    if (job.coverage !== undefined && !(await job.coverage.admit(folder, php, probe, cwd, token))) {
      return;
    }
    const testoVersion = job.coverage === undefined ? undefined : installedTestoVersion(executable);
    for (const { parts, targets: processTargets } of profiled.processes) {
      if (token.isCancellationRequested) {
        return;
      }
      const index = job.processes.next++;
      const staged = prefix.length === 0 ? undefined : job.staging.prepare(cwd, index);
      const processFolder = job.reports?.processFolder(index);
      const coverage = job.coverage?.process(
        folder,
        cwd,
        processTargets,
        processFolder,
        testoVersion,
        staged === undefined || processFolder === undefined ? undefined : outputFolder(processFolder, staged, mapper),
        staged === undefined ? undefined : { cwd: mapper.toContainer(cwd), toHost: (file) => mapper.toHost(file) },
        { environment, profileTypes: parts.types ?? [] },
      );
      const report = job.reports?.argumentsFor(
        index,
        folder.uri,
        settings.runnerOptions,
        executable,
        (processFolder) => outputFolder(processFolder, staged, mapper),
        job.profile?.settings,
        job.mutation,
      );
      if (report?.notice !== undefined) {
        run.appendOutput(`${report.notice}\r\n`);
        job.observer.notice(folder.uri.fsPath, report.notice, false);
      }
      const testo = processArguments({ ...parts, coverage: coverage?.testoArguments ?? [], reports: report?.flags ?? [] });
      const launch = processLaunch({
        inherited: process.env,
        env: settings.env,
        phpOptions: settings.phpOptions,
        namesIgnoreCase: WINDOWS_HOST,
        prefixed: prefix.length > 0,
        ...(job.debugPort === undefined ? {} : { debugOptions: debugPhpOptions(job.debugPort) }),
        ...(coverage === undefined ? {} : { coverage }),
      });
      const command = processCommand({
        prefix,
        php,
        phpOptions: launch.phpOptions,
        script: executable,
        testoArguments: testo,
        mapper,
        cwd,
        pidFile: staged?.pidFile ?? '',
        variables: launch.variables,
      });
      const childEnvironment = launch.environment;
      const toHost = (file: string): string => mapper.toHost(file);
      const reportContainer =
        staged === undefined ? undefined : { stagingFolder: mapper.toContainer(staged.process), processFolder, toHost };
      const spec: ProcessSpec = {
        output: new RunSession(
          run,
          this.tree,
          job.started,
          job.copies,
          (announced) => {
            job.reports?.announce(index, cwd, folder.uri.fsPath, announced, reportContainer);
            coverage?.announce(announced, reportContainer);
          },
          toHost,
        ),
        command,
        startError: (reason) =>
          prefix.length === 0
            ? `Could not start ${php}: ${reason}. Set testo.php to the PHP interpreter.`
            : prefixStartError(prefix, reason),
        ...(childEnvironment === undefined ? {} : { environment: childEnvironment }),
        ...(staged === undefined
          ? {}
          : {
              stopInContainer: (closed: Promise<void>) => stopInContainer(job.staging, prefix, mapper, cwd, index, closed),
              // The run has ended by then, so its warnings show only as notifications.
              afterAbandoned: () => {
                for (const warning of job.staging.cleanUp(cwd, index, job.reports?.processFolder(index))) {
                  void vscode.window.showWarningMessage(warning);
                }
              },
            }),
        cwd: coverage?.cwd ?? cwd,
        folder: folder.uri.fsPath,
        index,
        listener: job.observer,
        warn: (message) => {
          void vscode.window.showWarningMessage(message);
        },
      };
      const end = await runProcess(spec, token);
      // A process still running in the container keeps its staging folder and pid file (S10 criterion 19).
      if (staged !== undefined && end !== 'abandoned') {
        for (const warning of job.staging.cleanUp(cwd, index, job.reports?.processFolder(index))) {
          this.tell(job, folder, warning, 'warning');
        }
      }
      job.reports?.exited(index);
      coverage?.exited(end === 'closed');
    }
  }

  /** The settings, paths and Testo processes of [folder] in [job]; a Mutation-profile run drops the user's report flags (Q8). */
  private planOf(job: RunJob, folder: vscode.WorkspaceFolder, targets: TestLocation[] | undefined) {
    const read = readSettings(folder.uri, job.profile?.settings);
    const settings = job.mutation ? { ...read, runnerOptions: mutationRunnerOptions(read.runnerOptions) } : read;
    const { executable, config, cwd } = runPathsOf(folder, settings);
    const mapper = new PathMapper(settings.pathMappings.mappings, WINDOWS_HOST);
    const options = { runnerOptions: settings.runnerOptions, ...(config === undefined ? {} : { config: mapper.toContainer(config) }) };
    const invocations =
      job.scope === undefined
        ? buildInvocations(targets, cwd, options)
        : { processes: [{ leading: scopeInvocation(scopeInContainer(job.scope, (path) => mapper.toContainer(path)), options), selectors: [] }], targetLists: [[]], outside: [] };
    const profiled = applyProfile(invocations.processes, invocations.targetLists, job.profile);
    return { settings, executable, cwd, mapper, invocations, profiled };
  }

  /** The warnings of S10 criteria 2 and 7 and of a bad testo.commandPrefix, once per settings change. */
  private warnAboutSettings(job: RunJob, folder: vscode.WorkspaceFolder, settings: TestoSettings, mapper: PathMapper): void {
    const key = folder.uri.fsPath;
    if (this.settingNotices.fresh(key, 'pathMappings', settings.pathMappings.raw)) {
      for (const problem of settings.pathMappings.problems) {
        this.tell(job, folder, problem, 'warning');
      }
    }
    const prefixProblem = settings.commandPrefixSetting.problem;
    if (this.settingNotices.fresh(key, 'commandPrefix', settings.commandPrefixSetting.raw) && prefixProblem !== undefined) {
      this.tell(job, folder, prefixProblem, 'warning');
    }
    const containerCwd = containerCwdWarning(settings.commandPrefix, mapper);
    if (this.settingNotices.fresh(key, 'containerCwd', [settings.commandPrefix, settings.pathMappings.raw]) && containerCwd !== undefined) {
      this.tell(job, folder, containerCwd, 'warning');
    }
  }

  /** A line in the run's output and a notice in the panel; [popup] also shows it as a notification. */
  private tell(job: RunJob, folder: vscode.WorkspaceFolder, text: string, popup: 'error' | 'warning' | undefined): void {
    job.run.appendOutput(`${text}\r\n`);
    job.observer.notice(folder.uri.fsPath, text, popup === 'error');
    if (popup === 'error') {
      void vscode.window.showErrorMessage(text);
    } else if (popup === 'warning') {
      void vscode.window.showWarningMessage(text);
    }
  }
}

/** This extension's version, for `run.json` (S7 criterion 2). */
const EXTENSION_VERSION = extensionVersion(vscode.extensions.getExtension('Testo.testo-vscode')?.packageJSON);

/** The Testo version Composer installed for the run's first workspace folder, for `run.json` (S7 criterion 2). */
function testoVersion(folders: readonly vscode.WorkspaceFolder[], values: ProfileValues | undefined): { testo?: string } {
  const [first] = folders;
  const version = first === undefined ? undefined : installedTestoVersion(runPathsOf(first, readSettings(first.uri, values)).executable);
  return version === undefined ? {} : { testo: version };
}

function extensionVersion(packageJson: unknown): string {
  const version = typeof packageJson === 'object' && packageJson !== null ? (packageJson as Record<string, unknown>)['version'] : undefined;
  return typeof version === 'string' ? version : 'unknown';
}

/** The observer of a new run that gives each event to [observer] and to whatever joins its listeners later. */
function listening(observer: RunObserver): Pick<RunJob, 'observer' | 'listeners'> {
  const listeners = [observer];
  return { observer: fanOut(listeners), listeners };
}

/** One run of a request: its targets by folder; `processes` numbers its processes across its folders. */
interface RunJob {
  readonly request: vscode.TestRunRequest;
  readonly run: vscode.TestRun;
  readonly byFolder: Map<vscode.WorkspaceFolder, TestLocation[] | undefined>;
  readonly started: StartedTests<vscode.TestItem>;
  /** The outcomes of the copies of the abstract items the request holds. */
  readonly copies: CopyOutcomes;
  readonly processes: { next: number };
  /** The named profile the run uses (spec S11, criterion 7). */
  readonly profile?: TestoProfile;
  /** Set when the run begins. */
  reports: ReportRun | undefined;
  /** Hears the run's events: gives them to each of {@link listeners}. */
  readonly observer: RunObserver;
  /** The runner's observer, and from the run's begin also its recording (S7 criterion 1). */
  readonly listeners: RunObserver[];
  began: boolean;
  /** The staging folders of processes under a prefix; named after the run folder once the run begins. */
  staging: RunStaging;
  /** The Xdebug port of a debug run; absent in a plain run. */
  readonly debugPort?: number;
  /** The coverage side of a run of the Coverage profile. */
  coverage?: CoverageJob;
  /** What a run from a CodeLens selects in place of targets. */
  readonly scope?: RunScope;
  /** A run of the Mutation profile: its processes write coverage-xml and JUnit into their own folders (spec S9, criterion 1). */
  readonly mutation?: boolean;
}

function profileOf(job: RunJob): HistoryProfile {
  if (job.mutation === true) {
    return 'mutation';
  }
  if (job.coverage !== undefined) {
    return 'coverage';
  }
  return job.debugPort === undefined ? 'run' : 'debug';
}
