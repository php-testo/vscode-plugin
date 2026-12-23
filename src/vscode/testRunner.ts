import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { existsSync } from 'node:fs';
import * as path from 'node:path';
import * as readline from 'node:readline';
import * as vscode from 'vscode';
import { buildInvocations } from '../testo/commandLine';
import { normalizePath, type TestLocation } from '../testo/locationHint';
import { failureLine, RunReader, stackFrames, type RunEvent } from '../testo/runReader';
import { workingDirectory } from '../testo/workingDirectory';
import { readSettings, type TestoSettings } from './settings';
import type { TestTree } from './testTree';

/** The oldest Testo with every attribute the results use (`status`, `testSuite`, `testType`). */
const RECOMMENDED_TESTO = '0.10.40';

/** Runs Testo for a Test Explorer request and reports what it says back onto the tree. */
export class TestRunner {
  constructor(
    private readonly controller: vscode.TestController,
    private readonly tree: TestTree,
  ) {}

  async run(request: vscode.TestRunRequest, token: vscode.CancellationToken): Promise<void> {
    const run = this.controller.createTestRun(request);
    try {
      for (const [folder, targets] of this.targetsByFolder(request)) {
        if (token.isCancellationRequested) {
          break;
        }
        await this.runFolder(run, folder, targets, token);
      }
    } finally {
      run.end();
    }
  }

  /** The requested locations of each workspace folder; undefined locations run the whole folder. */
  private targetsByFolder(request: vscode.TestRunRequest): Map<vscode.WorkspaceFolder, TestLocation[] | undefined> {
    const byFolder = new Map<vscode.WorkspaceFolder, TestLocation[] | undefined>();
    if (request.include === undefined) {
      for (const folder of vscode.workspace.workspaceFolders ?? []) {
        byFolder.set(folder, undefined);
      }
      return byFolder;
    }
    for (const item of request.include) {
      const location = this.tree.locationOf(item);
      const folder = item.uri === undefined ? undefined : vscode.workspace.getWorkspaceFolder(item.uri);
      if (location === undefined || folder === undefined) {
        continue;
      }
      const targets = byFolder.get(folder) ?? [];
      targets.push(withoutDataSet(location));
      byFolder.set(folder, targets);
    }
    return byFolder;
  }

  private async runFolder(
    run: vscode.TestRun,
    folder: vscode.WorkspaceFolder,
    targets: TestLocation[] | undefined,
    token: vscode.CancellationToken,
  ): Promise<void> {
    const settings = readSettings(folder.uri);
    const executable = path.resolve(folder.uri.fsPath, settings.executable);
    const config = settings.config === undefined ? undefined : path.resolve(folder.uri.fsPath, settings.config);
    const cwd = workingDirectory({
      workspaceFolder: folder.uri.fsPath,
      executable,
      ...(settings.cwd === undefined ? {} : { cwd: settings.cwd }),
      ...(config === undefined ? {} : { config }),
      exists: existsSync,
    });
    const invocations = buildInvocations(targets, cwd, {
      runnerOptions: settings.runnerOptions,
      ...(config === undefined ? {} : { config }),
    });
    for (const outside of invocations.outside) {
      run.appendOutput(`Skipped ${outside}: it is outside the working directory ${cwd}.\r\n`);
    }
    if (!existsSync(executable)) {
      const message = `Testo is not found at ${executable}. Install testo/testo with Composer or set testo.executable.`;
      run.appendOutput(`${message}\r\n`);
      void vscode.window.showErrorMessage(message);
      return;
    }
    for (const testoArguments of invocations.argumentLists) {
      if (token.isCancellationRequested) {
        return;
      }
      await runProcess(new RunSession(run, this.tree), settings, [executable, ...testoArguments], cwd, token);
    }
  }
}

function runProcess(
  session: RunSession,
  settings: TestoSettings,
  phpArguments: readonly string[],
  cwd: string,
  token: vscode.CancellationToken,
): Promise<void> {
  session.output(`> ${[settings.php, ...phpArguments].join(' ')}`);
  const cannotStart = (error: unknown): void => {
    const reason = error instanceof Error ? error.message : String(error);
    session.output(`Could not start ${settings.php}: ${reason}. Set testo.php to the PHP interpreter.`);
  };
  let child: ChildProcessWithoutNullStreams;
  try {
    // spawn throws at once instead of emitting 'error' for some files, such as a .bat on Windows.
    child = spawn(settings.php, phpArguments, { cwd });
  } catch (error) {
    cannotStart(error);
    return Promise.resolve();
  }
  const cancel = token.onCancellationRequested(() => child.kill());
  readline.createInterface({ input: child.stdout }).on('line', (line) => {
    session.readLine(line);
  });
  readline.createInterface({ input: child.stderr }).on('line', (line) => {
    session.output(line);
  });
  return new Promise((resolve) => {
    child.on('error', cannotStart);
    child.on('close', (code) => {
      cancel.dispose();
      session.output(`Testo exited with code ${String(code)}.`);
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
        break;
      case 'skipped':
        this.run.skipped(item);
        break;
      case 'failed':
        this.fail(item, event);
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
    let item = this.tree.findItem(location);
    if (item !== undefined && location.coordinates !== undefined) {
      item = this.tree.dataSetItem(item, location, event.name);
    }
    if (item === undefined) {
      return;
    }
    if (event.summary !== undefined) {
      item.description = event.summary;
    }
    this.items.set(event.nodeId, item);
    if (!event.isSuite) {
      this.run.started(item);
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

/** A data set runs through its method or function: Testo selects tests by name, not by data set. */
function withoutDataSet(location: TestLocation): TestLocation {
  return {
    path: location.path,
    ...(location.symbol === undefined ? {} : { symbol: location.symbol }),
    ...(location.member === undefined ? {} : { member: location.member }),
  };
}
