import * as assert from 'node:assert/strict';
import * as path from 'node:path';
import * as vscode from 'vscode';
import type { TestoExtensionApi } from '../../src/extension';
import { activateTesto, recordOutcomes } from './testItems';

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
    const testo = vscode.workspace.getConfiguration('testo');
    await testo.update('codeLens.run', false, vscode.ConfigurationTarget.Workspace);
    try {
      assert.deepEqual((await lensesIn('testo.php')).map((lens) => lens.command?.title), []);
    } finally {
      await testo.update('codeLens.run', undefined, vscode.ConfigurationTarget.Workspace);
    }
    assert.equal((await lensesIn('testo.php')).length, 3);
  });

  it('shows «Run all» and one «Run suite» per suite in the config file', async () => {
    const titles = (await lensesIn('testo.php')).map((lens) => lens.command?.title);
    assert.deepEqual(titles, ['Run all', 'Run suite Unit', 'Run suite Sources']);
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
