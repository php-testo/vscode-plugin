import * as assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as vscode from 'vscode';
import type { TestoExtensionApi } from '../../src/extension';
import { activateTesto, recordOutcomes, updateWorkspaceSetting } from './testItems';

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
