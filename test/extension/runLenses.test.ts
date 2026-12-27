import * as assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as vscode from 'vscode';
import type { TestoExtensionApi } from '../../src/extension';
import { activateTesto, hasXdebug, recordOutcomes, testPhp, updateWorkspaceSetting, useTestPhp } from './testItems';

/** The lenses VS Code shows in [file] of the fixture workspace, resolved. */
async function lensesIn(file: string): Promise<vscode.CodeLens[]> {
  const folder = vscode.workspace.workspaceFolders?.[0];
  assert.ok(folder, 'the fixture workspace is open');
  const uri = vscode.Uri.file(path.join(folder.uri.fsPath, file));
  await vscode.workspace.openTextDocument(uri);
  return (await vscode.commands.executeCommand<vscode.CodeLens[] | undefined>('vscode.executeCodeLensProvider', uri)) ?? [];
}

describe('Testo run lenses (spec S2, criteria 29-31)', () => {
  let api: TestoExtensionApi;

  before(async () => {
    api = await activateTesto();
  });

  // S13 criterion 2: testo.codeLens.run false hides the run lenses of the folder, and true brings them back.
  it('shows no run lens while testo.codeLens.run is off', async () => {
    await updateWorkspaceSetting('codeLens.run', false);
    try {
      assert.deepEqual((await lensesIn('testo.php')).map((lens) => lens.command?.title), []);
    } finally {
      await updateWorkspaceSetting('codeLens.run', undefined);
    }
    assert.equal((await lensesIn('testo.php')).length, 3);
  });

  it('shows «Run all» and one «Run suite» per suite in the config file', async () => {
    const titles = (await lensesIn('testo.php')).map((lens) => lens.command?.title);
    assert.deepEqual(titles, ['Run all', 'Run suite Unit', 'Run suite Sources']);
  });

  // S19 criteria 1, 2: a second config file the folder's testo.php does not reach runs as itself.
  it('shows «Run all» in a second config file and runs it with that file as --config', async function () {
    this.timeout(120000);
    const lenses = await lensesIn('testo.ci.php');
    assert.deepEqual(lenses.map((lens) => lens.command?.title), ['Run all', 'Run suite Ci']);
    const runAll = lenses[0]?.command;
    assert.ok(runAll, 'the config file has a «Run all» lens');
    const earlier = api.latestReports().find((report) => report.format === 'html')?.path;
    const args: unknown[] = runAll.arguments ?? [];
    await vscode.commands.executeCommand(runAll.command, ...args);
    const html = api.latestReports().find((report) => report.format === 'html');
    assert.ok(html && html.path !== earlier, 'the run wrote its own reports');
    const record = JSON.parse(fs.readFileSync(path.join(path.dirname(path.dirname(html.path)), 'run.json'), 'utf8')) as { processes: { command: string[] }[] };
    const command = record.processes[0]?.command ?? [];
    const config = command[command.indexOf('--config') + 1] ?? '';
    assert.equal(path.basename(config), 'testo.ci.php', `--config in ${command.join(' ')}`);
  });

  // S2 exit check S2.4: a group lens runs the group alone.
  it('runs the tests of a group from its lens', async function () {
    this.timeout(120000);
    const lens = (await lensesIn('tests/CalculatorTest.php')).find((candidate) => candidate.command?.title === 'Run group arithmetic');
    assert.ok(lens?.command, 'the group has a lens');
    const original = api.controller.createTestRun.bind(api.controller);
    const names: (string | undefined)[] = [];
    api.controller.createTestRun = (request, name, persist) => {
      names.push(name);
      return original(request, name, persist);
    };
    const outcomes = recordOutcomes(api.controller);
    try {
      const args: unknown[] = lens.command.arguments ?? [];
      await vscode.commands.executeCommand(lens.command.command, ...args);
    } finally {
      api.controller.createTestRun = original;
    }
    assert.deepEqual([...outcomes.entries()], [['adds', 'passed']], 'only the test of the group runs');
    assert.deepEqual(names, ['Run group arithmetic'], 'the run is named after the lens');
  });
});

/** What a run's record says of its kind, request and processes. */
interface RunRecord {
  readonly profile: string;
  readonly request: unknown;
  readonly processes: readonly { readonly command: readonly string[] }[];
}

// Spec S21, criteria 1-3, 5, 6 (#775): a CodeLens run reruns in another kind, and Rerun repeats it in that kind.
describe('a rerun of a CodeLens run in a kind (spec S21)', () => {
  let api: TestoExtensionApi;

  before(async () => {
    api = await activateTesto();
    await useTestPhp();
  });

  function latestRunFolder(): string {
    const html = api.latestReports().find((report) => report.format === 'html');
    assert.ok(html, 'the run wrote its HTML report');
    return path.dirname(path.dirname(html.path));
  }

  function recordOf(folder: string): RunRecord {
    return JSON.parse(fs.readFileSync(path.join(folder, 'run.json'), 'utf8')) as RunRecord;
  }

  /** Runs [command]; gives the output of the runs it created, the coverage they added and the messages it showed. */
  async function watched(command: string): Promise<{ readonly output: string; readonly coverage: number; readonly messages: readonly string[] }> {
    const createTestRun = api.controller.createTestRun.bind(api.controller);
    const output: string[] = [];
    let coverage = 0;
    api.controller.createTestRun = (request, name, persist) => {
      const run = createTestRun(request, name, persist);
      return new Proxy(run, {
        get(target, property, receiver) {
          const original: unknown = Reflect.get(target, property, receiver);
          if (typeof original !== 'function') {
            return original;
          }
          return (...args: unknown[]) => {
            if (property === 'appendOutput') {
              output.push(String(args[0]));
            } else if (property === 'addCoverage') {
              coverage++;
            }
            return (original as (...values: unknown[]) => unknown).apply(target, args);
          };
        },
      });
    };
    const window = vscode.window as { showInformationMessage: unknown };
    const showInformationMessage = window.showInformationMessage;
    const messages: string[] = [];
    window.showInformationMessage = (message: string) => {
      messages.push(message);
      return Promise.resolve(undefined);
    };
    try {
      await vscode.commands.executeCommand(command);
    } finally {
      api.controller.createTestRun = createTestRun;
      window.showInformationMessage = showInformationMessage;
    }
    return { output: output.join(''), coverage, messages };
  }

  it('reruns «Run suite Unit» with Coverage, then Rerun repeats it as Coverage', async function () {
    this.timeout(300000);
    const php = testPhp();
    const xdebug = await hasXdebug(php);
    const lens = (await lensesIn('testo.php')).find((candidate) => candidate.command?.title === 'Run suite Unit');
    assert.ok(lens?.command, 'the config file has a «Run suite Unit» lens');
    const args: unknown[] = lens.command.arguments ?? [];
    await vscode.commands.executeCommand(lens.command.command, ...args);
    const lensRun = latestRunFolder();
    const recorded = recordOf(lensRun);
    assert.equal(recorded.profile, 'run');
    assert.deepEqual(recorded.request, { scope: { kind: 'suite', config: 'testo.php', suite: 'Unit' }, folder: path.basename(vscode.workspace.workspaceFolders?.[0]?.uri.fsPath ?? '') });

    const withCoverage = await watched('testo.rerun.coverage');
    assert.deepEqual(withCoverage.messages.filter((message) => message.includes('repeats only as a Run')), [], 'criterion 6');
    if (!xdebug) {
      // Criterion 5: refused as a Coverage run of tests is, with no Testo process.
      assert.ok(withCoverage.output.includes(`Cannot collect coverage: Xdebug is not loaded in ${php}.`), withCoverage.output);
      assert.ok(!withCoverage.output.split('\r\n').some((line) => line.startsWith('> ')), 'no Testo process starts');
      return;
    }
    const coverageRun = latestRunFolder();
    assert.notEqual(coverageRun, lensRun, 'the rerun wrote its own reports');
    const coverageRecord = recordOf(coverageRun);
    assert.equal(coverageRecord.profile, 'coverage', 'criterion 3: run.json records the kind');
    assert.deepEqual(coverageRecord.request, recorded.request, 'the same scope');
    const command = coverageRecord.processes[0]?.command ?? [];
    assert.equal(command[command.indexOf('--suite') + 1], 'Unit', command.join(' '));
    assert.ok(command.some((part) => part.startsWith('--coverage')), command.join(' '));
    assert.ok(withCoverage.coverage > 0, 'the run adds coverage');

    const repeated = await watched('testo.history.repeat');
    assert.deepEqual(repeated.messages.filter((message) => message.includes('repeats only as a Run')), [], 'criterion 6');
    const repeatRun = latestRunFolder();
    assert.notEqual(repeatRun, coverageRun, 'Rerun wrote its own reports');
    assert.equal(recordOf(repeatRun).profile, 'coverage', 'criterion 2: Rerun repeats the recorded kind');
  });

  // Criterion 5 through the scope runner, which CI can reach without Xdebug: a Debug rerun of a lens run under a
  // command prefix is refused as a Debug run of tests is, before any process.
  it('refuses a Debug rerun of «Run suite Unit» under a command prefix', async function () {
    this.timeout(180000);
    const lens = (await lensesIn('testo.php')).find((candidate) => candidate.command?.title === 'Run suite Unit');
    assert.ok(lens?.command, 'the config file has a «Run suite Unit» lens');
    const args: unknown[] = lens.command.arguments ?? [];
    await vscode.commands.executeCommand(lens.command.command, ...args);
    assert.equal(recordOf(latestRunFolder()).profile, 'run');

    await updateWorkspaceSetting('commandPrefix', ['docker', 'exec', 'c1']);
    try {
      const debug = await watched('testo.rerun.debug');
      assert.deepEqual(debug.messages.filter((message) => message.includes('repeats only as a Run')), [], 'criterion 6');
      assert.ok(debug.output.includes('Debugging through testo.commandPrefix is not supported yet.'), debug.output);
      assert.ok(!debug.output.split('\r\n').some((line) => line.startsWith('> ')), 'no Testo process starts');
    } finally {
      await updateWorkspaceSetting('commandPrefix', undefined);
    }
  });
});
