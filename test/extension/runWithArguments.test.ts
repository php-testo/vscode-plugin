import * as assert from 'node:assert/strict';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import * as path from 'node:path';
import * as vscode from 'vscode';
import type { TestoExtensionApi } from '../../src/extension';
import type { RunWithArgumentsResult } from '../../src/vscode/runWithArguments';
import { activateTesto, recordOutcomes, useTestPhp } from './testItems';

function fixtureFolder(): vscode.WorkspaceFolder {
  const folder = vscode.workspace.workspaceFolders?.[0];
  assert.ok(folder, 'the fixture workspace is open');
  return folder;
}

/** Runs [task] and gives its exit code. */
async function exitCodeOf(task: vscode.Task): Promise<number | undefined> {
  const ended = new Promise<number | undefined>((resolve) => {
    const listener = vscode.tasks.onDidEndTaskProcess((event) => {
      if (event.execution.task.name === task.name) {
        listener.dispose();
        resolve(event.exitCode);
      }
    });
  });
  await vscode.tasks.executeTask(task);
  return ended;
}

/** The task [label] of tasks.json, written there with [definition], as the extension resolves it. */
async function testoTask(label: string, definition: Record<string, unknown>): Promise<vscode.Task> {
  await vscode.workspace.getConfiguration('tasks', fixtureFolder().uri).update('version', '2.0.0', vscode.ConfigurationTarget.WorkspaceFolder);
  await vscode.workspace.getConfiguration('tasks', fixtureFolder().uri).update('tasks', [{ type: 'testo', label, ...definition }], vscode.ConfigurationTarget.WorkspaceFolder);
  const task = (await vscode.tasks.fetchTasks({ type: 'testo' })).find((each) => each.name === label);
  assert.ok(task, `tasks.json holds ${label}`);
  return task;
}

describe('Testo: Run with Arguments… (spec S8, criterion 16)', () => {
  let api: TestoExtensionApi;

  before(async () => {
    api = await activateTesto();
  });

  it('runs the folder with the arguments after `testo run`, keeps them for next time, and marks only what Testo reports', async function () {
    this.timeout(120000);
    const original = api.controller.createTestRun.bind(api.controller);
    const names: (string | undefined)[] = [];
    api.controller.createTestRun = (request, name, persist) => {
      names.push(name);
      return original(request, name, persist);
    };
    const outcomes = recordOutcomes(api.controller);
    const results: RunWithArgumentsResult[] = [];
    try {
      results.push(await vscode.commands.executeCommand<RunWithArgumentsResult>('testo.runWithArguments', { text: 'testo run --group arithmetic' }));
      results.push(await vscode.commands.executeCommand<RunWithArgumentsResult>('testo.runWithArguments', { text: 'run --group "arithmetic"' }));
      // A repeat from the history fills the box with the run's own arguments.
      results.push(await vscode.commands.executeCommand<RunWithArgumentsResult>('testo.runWithArguments', { text: '--group arithmetic', prefill: '--group "a b"' }));
    } finally {
      api.controller.createTestRun = original;
    }
    const [first, second, third] = results;
    assert.ok(first !== undefined && second !== undefined && third !== undefined, 'every run went ahead');
    assert.deepEqual(first.arguments, ['--group', 'arithmetic']);
    assert.equal(first.folder.fsPath, fixtureFolder().uri.fsPath);
    assert.equal(second.prefilled, 'testo run --group arithmetic', 'the input box shows the last arguments');
    assert.equal(third.prefilled, '--group "a b"', 'a repeat shows its own arguments');
    assert.deepEqual([...outcomes.entries()], [['adds', 'passed']], 'only the tests Testo reports are marked');
    assert.deepEqual(names, Array(3).fill('Run with arguments --group arithmetic'));
  });
});

describe('the testo task (spec S8, criteria 17, 18)', () => {
  let reports: string;

  before(async () => {
    await activateTesto();
    reports = mkdtempSync(path.join(tmpdir(), 'testo-task-'));
  });

  after(async () => {
    rmSync(reports, { recursive: true, force: true });
    rmSync(path.join(fixtureFolder().uri.fsPath, '.vscode'), { recursive: true, force: true });
    await vscode.workspace.getConfiguration('testo').update('config', undefined, vscode.ConfigurationTarget.Global);
    await vscode.workspace.getConfiguration('testo').update('executable', undefined, vscode.ConfigurationTarget.Global);
  });

  it('provides «testo run» with args ["run"] for the workspace folder', async () => {
    const tasks = (await vscode.tasks.fetchTasks({ type: 'testo' })).filter((task) => task.source === 'testo');
    assert.deepEqual(
      tasks.map((task) => [task.name, task.definition['args'] as unknown, typeof task.scope === 'object' ? task.scope.name : task.scope]),
      [['testo run', ['run'], fixtureFolder().name]],
    );
  });

  it('runs a task of tasks.json with its args in the named folder', async function () {
    this.timeout(120000);
    const junit = path.join(reports, 'junit.xml');
    const task = await testoTask('group', { args: ['run', '--group', 'arithmetic', `--log-junit=${junit}`], folder: fixtureFolder().name });
    assert.equal(await exitCodeOf(task), 0);
    assert.ok(existsSync(junit), 'Testo ran with the args and wrote the report');
  });

  it('passes testo.config as --config unless the args name one', async function () {
    this.timeout(120000);
    await vscode.workspace.getConfiguration('testo').update('config', 'missing-testo.php', vscode.ConfigurationTarget.Global);
    assert.notEqual(await exitCodeOf(await testoTask('configured', { args: ['run', '--group', 'arithmetic'] })), 0, 'Testo is given the missing config file');
    assert.equal(await exitCodeOf(await testoTask('own config', { args: ['run', '--group', 'arithmetic', '--config', 'testo.php'] })), 0);
  });

  it('ends with exit code 1 when PHP cannot be started, even when spawn throws at once', async function () {
    this.timeout(60000);
    // Node refuses to spawn a .bat directly on Windows with EINVAL, thrown, not emitted.
    await vscode.workspace.getConfiguration('testo').update('php', path.join(fixtureFolder().uri.fsPath, 'scripts', 'testo.bat'), vscode.ConfigurationTarget.Global);
    try {
      assert.equal(await exitCodeOf(await testoTask('no php', { args: ['run'] })), 1);
    } finally {
      await useTestPhp();
    }
  });

  it('ends with exit code 1 when Testo is not found', async function () {
    this.timeout(60000);
    await vscode.workspace.getConfiguration('testo').update('config', undefined, vscode.ConfigurationTarget.Global);
    await vscode.workspace.getConfiguration('testo').update('executable', 'vendor/bin/no-testo', vscode.ConfigurationTarget.Global);
    assert.equal(await exitCodeOf(await testoTask('missing', { args: ['run'] })), 1);
  });
});
