import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import * as readline from 'node:readline';
import * as vscode from 'vscode';
import { buildInvocations } from '../testo/commandLine';
import { debugEnvironment, debugPhpArguments, debugSessionConfiguration } from '../testo/debugLaunch';
import { runDebug, StartedTests, type DebugRunEnd, type StopToken } from '../testo/debugRun';
import { normalizePath, type TestLocation } from '../testo/locationHint';
import { failureLine, RunReader, stackFrames, type RunEvent } from '../testo/runReader';
import { placeResult } from '../testo/resultPlacement';
import { selectTests, withoutCovered } from '../testo/selection';
import type { ReportRun, ReportService } from './reports';
import { runPathsOf } from './runPaths';
import { silentObserver, type RunObserver } from './runObserver';
import { startDebugSession } from './debugSession';
import { readDebugPort, readSettings, type TestoSettings } from './settings';
import type { TestTree } from './testTree';

/** The oldest Testo with every attribute the results use (`status`, `testSuite`, `testType`). */
const RECOMMENDED_TESTO = '0.10.40';

/** Runs Testo for a Test Explorer request and reports what it says back onto the tree. */
export class TestRunner {
  constructor(
    private readonly controller: vscode.TestController,
    private readonly tree: TestTree,
    private readonly observer: RunObserver = silentObserver,
    private readonly reports?: ReportService,
  ) {}

  async run(request: vscode.TestRunRequest, token: vscode.CancellationToken): Promise<void> {
    const job = this.startJob(request, undefined);
    try {
      await this.runFolders(job, token);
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
        startSession: () => startDebugSession(debugSessionConfiguration(randomUUID(), port), job.run),
        runProcesses: (stop) => this.runFolders(job, stop),
        markStopped: (message) => {
          for (const item of job.started.pending()) {
            job.run.errored(item, new vscode.TestMessage(message));
          }
        },
      });
    } finally {
      this.endJob(job, end !== 'finished');
    }
  }

  private startJob(request: vscode.TestRunRequest, debugPort: number | undefined): RunJob {
    const byFolder = this.targetsByFolder(request);
    const folders = [...byFolder.keys()].map((folder) => folder.uri.fsPath);
    const job: RunJob = {
      run: this.controller.createTestRun(request),
      byFolder,
      started: new StartedTests(),
      processes: { next: 0 },
      reports: this.reports?.startRun(debugPort === undefined ? 'run' : 'debug', folders),
      ...(debugPort === undefined ? {} : { debugPort }),
    };
    this.observer.runStarted(folders);
    return job;
  }

  private endJob(job: RunJob, stopped: boolean): void {
    for (const line of job.reports?.end(stopped) ?? []) {
      job.run.appendOutput(`${line.text}\r\n`);
      this.observer.notice(line.folder, line.text, false);
    }
    job.run.end();
    this.observer.runEnded(stopped);
  }

  private async runFolders(job: RunJob, stop: StopToken): Promise<void> {
    for (const [folder, targets] of job.byFolder) {
      if (stop.isCancellationRequested) {
        return;
      }
      await this.runFolder(job, folder, targets, stop);
    }
  }

  /** The requested locations of each workspace folder; undefined locations run the whole folder. */
  private targetsByFolder(request: vscode.TestRunRequest): Map<vscode.WorkspaceFolder, TestLocation[] | undefined> {
    const byFolder = new Map<vscode.WorkspaceFolder, TestLocation[] | undefined>();
    const excluded = new Set(request.exclude ?? []);
    if (request.include === undefined && excluded.size === 0) {
      for (const folder of vscode.workspace.workspaceFolders ?? []) {
        byFolder.set(folder, undefined);
      }
      return byFolder;
    }
    const requested = withoutCovered(request.include ?? this.tree.roots(), (item) => item.parent);
    const items = excluded.size === 0 ? requested : selectTests(requested, excluded, (item) => this.tree.childrenOf(item));
    for (const item of items) {
      const location = this.tree.locationOf(item);
      const folder = item.uri === undefined ? undefined : vscode.workspace.getWorkspaceFolder(item.uri);
      if (location === undefined || folder === undefined) {
        continue;
      }
      const targets = byFolder.get(folder) ?? [];
      targets.push(location);
      byFolder.set(folder, targets);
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
    for (const testoArguments of invocations.argumentLists) {
      if (token.isCancellationRequested) {
        return;
      }
      const index = job.processes.next++;
      const report = job.reports?.argumentsFor(index, folder.uri, settings.runnerOptions, executable);
      if (report?.notice !== undefined) {
        run.appendOutput(`${report.notice}\r\n`);
        this.observer.notice(folder.uri.fsPath, report.notice, false);
      }
      const testo = [...testoArguments, ...(report?.flags ?? [])];
      const spec = {
        session: new RunSession(run, this.tree, job.started, (announced) =>
          job.reports?.announce(index, cwd, folder.uri.fsPath, announced),
        ),
        settings,
        ...(job.debugPort === undefined
          ? { phpArguments: [executable, ...testo] }
          : {
              phpArguments: debugPhpArguments(job.debugPort, executable, testo),
              environment: debugEnvironment(process.env, process.platform === 'win32'),
            }),
        cwd,
        folder: folder.uri.fsPath,
        index,
        observer: this.observer,
      };
      await runProcess(spec, token);
      job.reports?.exited(index);
    }
  }
}

/** One run of a request: its targets by folder; `processes` numbers its processes across its folders. */
interface RunJob {
  readonly run: vscode.TestRun;
  readonly byFolder: Map<vscode.WorkspaceFolder, TestLocation[] | undefined>;
  readonly started: StartedTests<vscode.TestItem>;
  readonly processes: { next: number };
  readonly reports: ReportRun | undefined;
  /** The Xdebug port of a debug run; absent in a plain run. */
  readonly debugPort?: number;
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

function runProcess(spec: ProcessSpec, token: StopToken): Promise<void> {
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
    return Promise.resolve();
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
      resolve();
    });
  });
}

/** One Testo process: its TeamCity events applied to the tree. */
class RunSession {
  private readonly reader = new RunReader();
  private readonly items = new Map<string, vscode.TestItem>();

  constructor(
    private readonly run: vscode.TestRun,
    private readonly tree: TestTree,
    private readonly started: StartedTests<vscode.TestItem>,
    private readonly onReport: (report: Extract<RunEvent, { kind: 'report' }>) => void,
  ) {}

  /** A line of plain output, not tied to a test. */
  output(text: string, item?: vscode.TestItem): void {
    this.run.appendOutput(`${text.replace(/\r?\n/g, '\r\n')}\r\n`, undefined, item);
  }

  readLine(line: string): void {
    const events = this.reader.readLine(line);
    if (events.length === 0 && !line.includes('##teamcity[')) {
      this.output(line);
    }
    for (const event of events) {
      this.apply(event);
    }
  }

  private apply(event: RunEvent): void {
    switch (event.kind) {
      case 'started':
        this.start(event);
        return;
      case 'problem':
        this.output(`Testo: ${event.description}`);
        void vscode.window.showErrorMessage(`Testo: ${event.description}`);
        return;
      case 'tooOld':
        this.warnTooOld(event.version);
        return;
      case 'report':
        this.onReport(event);
        return;
    }
    const item = this.items.get(event.nodeId);
    if (item === undefined) {
      return;
    }
    switch (event.kind) {
      case 'output':
        this.output(event.text, item);
        break;
      case 'passed':
        if (event.note !== undefined) {
          this.output(`${item.label}: ${event.note}`, item);
        }
        this.run.passed(item, event.duration);
        this.started.finished(item);
        break;
      case 'skipped':
        this.run.skipped(item);
        this.started.finished(item);
        break;
      case 'failed':
        this.fail(item, event);
        this.started.finished(item);
        break;
    }
  }

  private warnTooOld(version: string | undefined): void {
    const running = version === undefined ? 'This Testo' : `Testo ${version}`;
    const message = `${running} is too old for the Testo extension: its results carry no node ids. Update testo/testo to ${RECOMMENDED_TESTO} or later.`;
    this.output(message);
    void vscode.window.showWarningMessage(message);
  }

  private start(event: Extract<RunEvent, { kind: 'started' }>): void {
    const location = event.location;
    if (location === undefined) {
      return;
    }
    const node = {
      location,
      name: event.name,
      ...(event.testType === undefined ? {} : { testType: event.testType }),
      ...(event.parentNodeId === undefined ? {} : { parentNodeId: event.parentNodeId }),
    };
    const placement = placeResult(node, {
      has: (id) => this.tree.itemById(id) !== undefined,
      idOfNode: (nodeId) => this.items.get(nodeId)?.id,
    });
    const item =
      placement.kind === 'existing'
        ? this.tree.itemById(placement.id)
        : placement.kind === 'file'
          ? this.tree.fileItem(location.path)
          : this.tree.addCreated(placement);
    if (item === undefined) {
      return;
    }
    if (event.summary !== undefined) {
      item.description = event.summary;
    }
    this.items.set(event.nodeId, item);
    if (!event.isSuite) {
      this.run.started(item);
      this.started.started(item);
    }
  }

  private fail(item: vscode.TestItem, event: Extract<RunEvent, { kind: 'failed' }>): void {
    const message =
      event.expected !== undefined && event.actual !== undefined
        ? vscode.TestMessage.diff(event.message, event.expected, event.actual)
        : new vscode.TestMessage(event.message);
    if (event.details !== undefined) {
      message.stackTrace = stackFrames(event.details).map(
        (frame) =>
          new vscode.TestMessageStackFrame(
            frame.label,
            frame.path === undefined ? undefined : vscode.Uri.file(frame.path),
            frame.line === undefined ? undefined : new vscode.Position(frame.line, 0),
          ),
      );
      this.output(event.details, item);
    }
    const location = messageLocation(item, event.details);
    if (location !== undefined) {
      message.location = location;
    }
    if (event.status === 'failed') {
      this.run.failed(item, message, event.duration);
    } else {
      this.run.errored(item, message, event.duration);
    }
  }
}

/** The line the test failed on when its stack trace passes through the test's file, else the test itself. */
function messageLocation(item: vscode.TestItem, details: string | undefined): vscode.Location | undefined {
  if (item.uri === undefined) {
    return undefined;
  }
  const line = details === undefined ? undefined : failureLine(details, normalizePath(item.uri.fsPath));
  if (line !== undefined) {
    return new vscode.Location(item.uri, new vscode.Position(line, 0));
  }
  return item.range === undefined ? undefined : new vscode.Location(item.uri, item.range);
}

