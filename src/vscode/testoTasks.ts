import type { ChildProcessWithoutNullStreams } from 'node:child_process';
import { spawnFile } from '../testo/spawnFile';
import { existsSync } from 'node:fs';
import * as vscode from 'vscode';
import { killProcessTree } from '../testo/infection/treeKill';
import { PROVIDED_TASK, readTaskDefinition, taskArguments, terminalText, testoNotFound, type TestoTaskDefinition } from '../testo/testoTask';
import type { PhpLocator } from './phpLocator';
import { runPathsOf } from './runPaths';
import { readSettings } from './settings';

const TASK_TYPE = 'testo';

/** The `testo` task type (spec S8, criteria 17, 18): `testo run` per folder, and the tasks of `tasks.json`. */
export class TestoTaskProvider implements vscode.TaskProvider {
  constructor(private readonly phpLocator: PhpLocator) {}

  provideTasks(): vscode.Task[] {
    return (vscode.workspace.workspaceFolders ?? []).map((folder) =>
      this.task({ ...PROVIDED_TASK.definition, args: [...PROVIDED_TASK.definition.args] }, folder, PROVIDED_TASK.name),
    );
  }

  resolveTask(task: vscode.Task): vscode.Task | undefined {
    const definition = readTaskDefinition(task.definition);
    return definition === undefined ? undefined : this.task(task.definition, task.scope, task.name, definition);
  }

  private task(
    raw: vscode.TaskDefinition,
    scope: vscode.Task['scope'],
    name: string,
    definition: TestoTaskDefinition | undefined = readTaskDefinition(raw),
  ): vscode.Task {
    const execution = new vscode.CustomExecution(async () => {
      const folder = folderOf(definition?.folder, scope);
      return Promise.resolve(new TestoTaskTerminal(this.phpLocator, folder, definition));
    });
    return new vscode.Task(raw, scope ?? vscode.TaskScope.Workspace, name, TASK_TYPE, execution, []);
  }
}

/** The folder named [name], else the task's [scope] when it is a folder, else the only workspace folder. */
function folderOf(name: string | undefined, scope: vscode.Task['scope']): vscode.WorkspaceFolder | undefined {
  const folders = vscode.workspace.workspaceFolders ?? [];
  if (name !== undefined) {
    return folders.find((folder) => folder.name === name);
  }
  if (typeof scope === 'object') {
    return scope;
  }
  return folders.length === 1 ? folders[0] : undefined;
}

/** The runner's text for a PHP that does not start. */
function cannotStart(php: string, reason: string): string {
  return `Could not start ${php}: ${reason}. Set testo.php to the PHP interpreter.`;
}

/** Runs one `testo` task and shows its output; ends with Testo's exit code. */
class TestoTaskTerminal implements vscode.Pseudoterminal {
  private readonly written = new vscode.EventEmitter<string>();
  private readonly closed = new vscode.EventEmitter<number>();
  readonly onDidWrite = this.written.event;
  readonly onDidClose = this.closed.event;
  private child: ChildProcessWithoutNullStreams | undefined;
  private markExited: () => void = () => undefined;
  /** Resolves once the process closed, so that a tree kill does not signal an id reused since. */
  private readonly exited = new Promise<void>((resolve) => {
    this.markExited = resolve;
  });
  private ended = false;

  constructor(
    private readonly phpLocator: PhpLocator,
    private readonly folder: vscode.WorkspaceFolder | undefined,
    private readonly definition: TestoTaskDefinition | undefined,
  ) {}

  open(): void {
    void this.start();
  }

  /** Ends Testo and the processes it started, as a stopped run does. */
  close(): void {
    const pid = this.child?.pid;
    if (pid !== undefined && this.child?.exitCode === null) {
      void killProcessTree(pid, this.exited);
    }
  }

  private async start(): Promise<void> {
    if (this.definition === undefined) {
      this.fail('A testo task needs "args", a list of strings, and an optional "folder", a workspace folder name.');
      return;
    }
    if (this.folder === undefined) {
      this.fail(
        this.definition.folder === undefined
          ? 'Name the workspace folder of the testo task in "folder".'
          : `No workspace folder is named ${this.definition.folder}.`,
      );
      return;
    }
    const settings = readSettings(this.folder.uri);
    const { executable, config, cwd } = runPathsOf(this.folder, settings);
    if (!existsSync(executable)) {
      this.fail(testoNotFound(executable));
      return;
    }
    let php = settings.php ?? 'php';
    let child: ChildProcessWithoutNullStreams;
    try {
      php = await this.phpLocator.binaryOf(this.folder, settings);
      // detached elsewhere than Windows: the process leads a group, which the tree kill of close() signals.
      child = spawnFile(php, taskArguments(executable, this.definition.args, config), { cwd, detached: process.platform !== 'win32' });
    } catch (error) {
      // spawn throws at once instead of emitting 'error' for some files.
      this.fail(cannotStart(php, error instanceof Error ? error.message : String(error)));
      return;
    }
    this.child = child;
    child.stdout.setEncoding('utf8').on('data', (text: string) => { this.written.fire(terminalText(text)); });
    child.stderr.setEncoding('utf8').on('data', (text: string) => { this.written.fire(terminalText(text)); });
    child.on('error', (error) => { this.fail(cannotStart(php, error.message)); });
    child.on('close', (code) => {
      this.markExited();
      this.end(code ?? 1);
    });
  }

  private fail(message: string): void {
    this.written.fire(`${message}\r\n`);
    this.end(1);
  }

  /** A process that fails to start reports both an error and a close: the task ends once. */
  private end(code: number): void {
    if (!this.ended) {
      this.ended = true;
      this.closed.fire(code);
    }
  }
}
