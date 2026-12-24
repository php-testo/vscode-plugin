import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import * as readline from 'node:readline';
import * as vscode from 'vscode';
import { buildInvocations } from '../testo/commandLine';
import { installedTestoVersion } from '../testo/installedVersion';
import type { ProfileKind } from '../testo/runFolders';
import { debugEnvironment, debugPhpArguments, debugSessionConfiguration } from '../testo/debugLaunch';
import { DebugRunLock, runDebug, StartedTests, type DebugRunEnd, type StopToken } from '../testo/debugRun';
import type { TestLocation } from '../testo/locationHint';
import { checkXdebug } from '../testo/xdebugCheck';
import { selectTests, withoutCovered } from '../testo/selection';
import { distinctTargets, type CopyOutcomes } from '../testo/abstractRuns';
import { copyOutcomes, reportAbstract, runTargets } from './abstractOutcomes';
import type { ReportRun, ReportService } from './reports';
import { CoverageJob, CoverageStore } from './coverage';
import { runPathsOf } from './runPaths';
import { RunSession } from './runSession';
import { silentObserver, type RunObserver } from './runObserver';
import { phpDebugInstalled, showDebugError, startDebugSession } from './debugSession';
import { readDebugPort, readSettings, type TestoSettings } from './settings';
import type { TestTree } from './testTree';

/** Runs Testo for a Test Explorer request and reports what it says back onto the tree. */
export class TestRunner {
  /** The coverage of the runs of the Coverage profile, for VS Code's detailed coverage. */
  readonly coverageStore = new CoverageStore();

  constructor(
    private readonly controller: vscode.TestController,
    private readonly tree: TestTree,
    private readonly observer: RunObserver = silentObserver,
    private readonly reports?: ReportService,
    /** Lets one debug run in at a time; given only by tests. */
    private readonly debugLock: DebugRunLock = new DebugRunLock(),
  ) {}

  async run(request: vscode.TestRunRequest, token: vscode.CancellationToken): Promise<void> {
    const job = this.startJob(request, undefined);
    this.begin(job);
    try {
      await this.runFolders(job, token);
    } finally {
      this.endJob(job, token.isCancellationRequested);
    }
  }

  /** Runs a request with coverage and adds the coverage of Testo's reports to the run (spec S6). */
  async coverage(request: vscode.TestRunRequest, token: vscode.CancellationToken): Promise<void> {
    const startedAt = Date.now();
    const job = this.startJob(request, undefined);
    job.coverage = new CoverageJob(job.run, this.coverageStore, this.observer, startedAt, (location) => this.tree.kindsOf(location));
    this.begin(job);
    try {
      await this.runFolders(job, token);
      await job.coverage.finish(token);
    } finally {
      this.endJob(job, token.isCancellationRequested);
    }
  }

  /** Runs a request under one PHP Debug session that Xdebug in every Testo process connects to. */
  async debug(request: vscode.TestRunRequest, token: vscode.CancellationToken): Promise<void> {
    const port = readDebugPort();
    const job = this.startJob(request, port);
    let end: DebugRunEnd = 'cancelled';
    try {
      end = await runDebug({
        cancel: token,
        lock: this.debugLock,
        // A run refused as busy must not reset the views or the reports of the debug run in progress.
        begin: () => {
          this.begin(job);
        },
        port,
        interpreters: [...job.byFolder.keys()].map((folder) => readSettings(folder.uri).php),
        phpDebugInstalled,
        checkXdebug: (php) => checkXdebug(php),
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

  private startJob(request: vscode.TestRunRequest, debugPort: number | undefined): RunJob {
    const items = this.itemsToRun(request);
    return {
      run: this.controller.createTestRun(request),
      byFolder: this.targetsByFolder(items),
      started: new StartedTests(),
      copies: copyOutcomes(this.tree, items ?? this.tree.roots()),
      processes: { next: 0 },
      reports: undefined,
      began: false,
      ...(debugPort === undefined ? {} : { debugPort }),
    };
  }

  /** The run begins: its reports folder is made and the views hear of it. */
  private begin(job: RunJob): void {
    const folders = [...job.byFolder.keys()].map((folder) => folder.uri.fsPath);
    job.reports = this.reports?.startRun(profileOf(job), folders);
    job.began = true;
    this.observer.runStarted(folders);
  }

  private endJob(job: RunJob, stopped: boolean): void {
    for (const line of job.reports?.end(stopped) ?? []) {
      job.run.appendOutput(`${line.text}\r\n`);
      this.observer.notice(line.folder, line.text, false);
    }
    reportAbstract(job.run, this.tree, job.copies);
    job.run.end();
    if (job.began) {
      this.observer.runEnded(stopped);
    }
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
    const settings = readSettings(folder.uri);
    const { executable, config, cwd } = runPathsOf(folder, settings);
    const invocations = buildInvocations(targets, cwd, {
      runnerOptions: settings.runnerOptions,
      ...(config === undefined ? {} : { config }),
    });
    for (const outside of invocations.outside) {
      const notice = `Skipped ${outside}: it is outside the working directory ${cwd}.`;
      run.appendOutput(`${notice}\r\n`);
      this.observer.notice(folder.uri.fsPath, notice, false);
    }
    if (!existsSync(executable)) {
      const message = `Testo is not found at ${executable}. Install testo/testo with Composer or set testo.executable.`;
      run.appendOutput(`${message}\r\n`);
      this.observer.notice(folder.uri.fsPath, message, true);
      void vscode.window.showErrorMessage(message);
      return;
    }
    if (job.coverage !== undefined && !(await job.coverage.admit(folder, settings.php, cwd))) {
      return;
    }
    const testoVersion = job.coverage === undefined ? undefined : installedTestoVersion(executable);
    for (const [processNumber, testoArguments] of invocations.argumentLists.entries()) {
      if (token.isCancellationRequested) {
        return;
      }
      const index = job.processes.next++;
      const coverage = job.coverage?.process(
        folder,
        cwd,
        invocations.targetLists[processNumber] ?? [],
        job.reports?.processFolder(index),
        testoVersion,
      );
      const report = job.reports?.argumentsFor(index, folder.uri, settings.runnerOptions, executable);
      if (report?.notice !== undefined) {
        run.appendOutput(`${report.notice}\r\n`);
        this.observer.notice(folder.uri.fsPath, report.notice, false);
      }
      const testo = [...testoArguments, ...(coverage?.testoArguments ?? []), ...(report?.flags ?? [])];
      const spec = {
        session: new RunSession(run, this.tree, job.started, job.copies, (announced) =>
          job.reports?.announce(index, cwd, folder.uri.fsPath, announced),
        ),
        settings,
        ...(job.debugPort === undefined
          ? {
              phpArguments: [...(coverage?.phpArguments ?? []), executable, ...testo],
              ...(coverage?.environment === undefined ? {} : { environment: coverage.environment }),
            }
          : {
              phpArguments: debugPhpArguments(job.debugPort, executable, testo),
              environment: debugEnvironment(process.env, process.platform === 'win32'),
            }),
        cwd,
        folder: folder.uri.fsPath,
        index,
        observer: this.observer,
      };
      const ran = await runProcess(spec, token);
      job.reports?.exited(index);
      coverage?.exited(ran);
    }
  }
}

/** One run of a request: its targets by folder; `processes` numbers its processes across its folders. */
interface RunJob {
  readonly run: vscode.TestRun;
  readonly byFolder: Map<vscode.WorkspaceFolder, TestLocation[] | undefined>;
  readonly started: StartedTests<vscode.TestItem>;
  /** The outcomes of the copies of the abstract items the request holds. */
  readonly copies: CopyOutcomes;
  readonly processes: { next: number };
  /** Set when the run begins. */
  reports: ReportRun | undefined;
  began: boolean;
  /** The Xdebug port of a debug run; absent in a plain run. */
  readonly debugPort?: number;
  /** The coverage side of a run of the Coverage profile. */
  coverage?: CoverageJob;
}

function profileOf(job: RunJob): ProfileKind {
  if (job.coverage !== undefined) {
    return 'coverage';
  }
  return job.debugPort === undefined ? 'run' : 'debug';
}

/** One Testo process to start: what it runs, where, and who hears about it. */
interface ProcessSpec {
  readonly session: RunSession;
  readonly settings: TestoSettings;
  readonly phpArguments: readonly string[];
  /** The child's whole environment; absent: the extension's own is inherited. */
  readonly environment?: Readonly<Record<string, string | undefined>>;
  readonly cwd: string;
  readonly folder: string;
  readonly index: number;
  readonly observer: RunObserver;
}

/** Runs one Testo process; settles with false when PHP could not start. */
function runProcess(spec: ProcessSpec, token: StopToken): Promise<boolean> {
  const { session, settings, observer, index } = spec;
  session.output(`> ${[settings.php, ...spec.phpArguments].join(' ')}`);
  observer.processStarted(index, spec.folder);
  let exited = false;
  const exit = (code: number | null): void => {
    if (!exited) {
      exited = true;
      observer.processExited(index, code);
    }
  };
  let failed = false;
  const cannotStart = (error: unknown): void => {
    failed = true;
    const reason = error instanceof Error ? error.message : String(error);
    session.output(`Could not start ${settings.php}: ${reason}. Set testo.php to the PHP interpreter.`);
    observer.processFailed(index, reason);
  };
  let child: ChildProcessWithoutNullStreams;
  try {
    // spawn throws at once instead of emitting 'error' for some files, such as a .bat on Windows.
    child = spawn(settings.php, spec.phpArguments, {
      cwd: spec.cwd,
      ...(spec.environment === undefined ? {} : { env: spec.environment }),
    });
  } catch (error) {
    cannotStart(error);
    exit(null);
    return Promise.resolve(false);
  }
  const cancel = token.onCancellationRequested(() => child.kill());
  readline.createInterface({ input: child.stdout }).on('line', (line) => {
    session.readLine(line);
    observer.stdout(index, line);
  });
  readline.createInterface({ input: child.stderr }).on('line', (line) => {
    session.output(line);
    observer.stderr(index, line);
  });
  return new Promise((resolve) => {
    child.on('error', cannotStart);
    child.on('close', (code) => {
      cancel.dispose();
      session.output(`Testo exited with code ${String(code)}.`);
      // A process that failed to start still closes, with a negative errno as its code.
      exit(failed ? null : code);
      resolve(!failed);
    });
  });
}
