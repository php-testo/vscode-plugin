import * as assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as vscode from 'vscode';
import type { TestoExtensionApi } from '../../src/extension';
import type { SetupCheck } from '../../src/testo/infection/setupChecks';
import { activateTesto } from './testItems';

// Spec S13, criteria 12-14 on the fixture workspace, which has no Infection, no testo/bridge-infection and no
// Infection config (`test/fixtures/workspace/composer.json`).

describe('the mutation testing setup (S13.5)', () => {
  let api: TestoExtensionApi;
  let workspace: string;

  before(async () => {
    api = await activateTesto();
    const folder = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;
    assert.ok(folder !== undefined);
    workspace = folder;
  });

  it('registers the check and its fixes', async () => {
    const commands = new Set(await vscode.commands.getCommands(true));
    for (const id of ['testo.mutation.checkSetup', ...['openSettings', 'howToInstall', 'installInfection', 'createConfig', 'runAllWithMutation'].map((fix) => `testo.mutation.setup.${fix}`)]) {
      assert.ok(commands.has(id), id);
    }
  });

  it('fails the Infection, adapter and config checks of a project without Infection', async () => {
    const checks = await api.mutations.checkSetup();
    assert.deepEqual(
      checks.map((check) => check.id),
      ['driver', 'infection', 'adapter', 'config', 'run'],
    );
    const byId = new Map<string, SetupCheck>(checks.map((check) => [check.id, check]));
    assert.deepEqual(
      ['infection', 'adapter', 'config'].map((id) => [byId.get(id)?.passed, byId.get(id)?.text]),
      [
        [false, 'Infection: not found'],
        [false, 'Testo adapter testo/bridge-infection: not installed'],
        [false, `Infection config: none in ${workspace}`],
      ],
    );
  });

  it('«Create infection.json5» writes the config with the autoload folders, opens it and passes the config check', async () => {
    const config = path.join(workspace, 'infection.json5');
    // A second PSR-4 folder tells the folders read from composer.json apart from the fallback `src`.
    const composer = path.join(workspace, 'composer.json');
    const original = fs.readFileSync(composer, 'utf8');
    const parsed = JSON.parse(original) as { autoload: { 'psr-4': Record<string, string> } };
    parsed.autoload['psr-4']['Fixture\\Lib\\'] = 'lib/';
    fs.writeFileSync(composer, JSON.stringify(parsed, null, 4));
    try {
      await vscode.commands.executeCommand('testo.mutation.setup.createConfig');
      assert.deepEqual(JSON.parse(fs.readFileSync(config, 'utf8')), {
        $schema: 'vendor/infection/infection/resources/schema.json',
        source: { directories: ['src', 'lib'] },
        testFramework: 'testo',
      });
      assert.equal(vscode.window.activeTextEditor?.document.uri.fsPath.toLowerCase(), config.toLowerCase());
      const checks = await api.mutations.checkSetup();
      assert.deepEqual(checks.find((check) => check.id === 'config'), { id: 'config', passed: true, text: 'Infection config: infection.json5', fixes: [] });
    } finally {
      await vscode.commands.executeCommand('workbench.action.closeActiveEditor');
      fs.rmSync(config, { force: true });
      fs.writeFileSync(composer, original);
    }
  });
});
