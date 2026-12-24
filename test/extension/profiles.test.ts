import * as assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as vscode from 'vscode';
import type { TestoExports, TestoExtensionApi } from '../../src/extension';

/** Waits until [check] holds, at most [ms] milliseconds. */
async function until(check: () => boolean, ms = 10000): Promise<void> {
  const end = Date.now() + ms;
  while (!check()) {
    if (Date.now() > end) {
      throw new Error('timed out');
    }
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
}

describe('Testo named profiles (S11.1)', () => {
  let api: TestoExtensionApi;
  const folder = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath ?? '';
  const settingsFolder = path.join(folder, '.vscode');
  const settingsFolderExisted = fs.existsSync(settingsFolder);

  before(async () => {
    const php = process.env['TESTO_PHP'];
    if (php !== undefined && php !== '') {
      await vscode.workspace.getConfiguration('testo').update('php', php, vscode.ConfigurationTarget.Global);
    }
    const extension = vscode.extensions.getExtension<TestoExports>('Testo.testo-vscode');
    assert.ok(extension, 'the extension is installed');
    api = await (await extension.activate()).api;
    await api.discovered;
  });

  after(async () => {
    await vscode.workspace.getConfiguration('testo').update('profiles', undefined, vscode.ConfigurationTarget.Workspace);
    if (!settingsFolderExisted) {
      fs.rmSync(settingsFolder, { recursive: true, force: true });
    }
  });

  // S11 criteria 1, 5-8: a workspace profile appears in its kinds, runs with its group filter, and leaves with its entry.
  it('creates a profile from the workspace list, runs it with --group, and disposes it when the entry goes', async function () {
    this.timeout(120000);
    const configuration = vscode.workspace.getConfiguration('testo');
    await configuration.update('profiles', [{ name: 'Arithmetic', kinds: ['run', 'debug'], groups: ['arithmetic'] }], vscode.ConfigurationTarget.Workspace);
    await until(() => api.namedProfiles.find('Arithmetic', 'run') !== undefined);
    const profile = api.namedProfiles.find('Arithmetic', 'run');
    assert.ok(profile);
    assert.equal(profile.label, 'Arithmetic');
    assert.equal(profile.kind, vscode.TestRunProfileKind.Run);
    assert.equal(profile.isDefault, false);
    assert.ok(api.namedProfiles.find('Arithmetic', 'debug'));
    assert.equal(api.namedProfiles.find('Arithmetic', 'coverage'), undefined);

    await profile.runHandler(new vscode.TestRunRequest(undefined, undefined, profile), new vscode.CancellationTokenSource().token);

    const html = api.latestReports().find((report) => report.format === 'html');
    assert.ok(html);
    const runFolder = path.dirname(path.dirname(html.path));
    const record = JSON.parse(fs.readFileSync(path.join(runFolder, 'run.json'), 'utf8')) as { processes: { command: string[] }[] };
    const command = record.processes[0]?.command ?? [];
    const group = command.indexOf('--group');
    assert.equal(command[group + 1], 'arithmetic');
    assert.ok(group < command.findIndex((part) => part.startsWith('--log-')), 'the filter comes before the reports (criterion 8)');

    await configuration.update('profiles', [], vscode.ConfigurationTarget.Workspace);
    await until(() => api.namedProfiles.find('Arithmetic', 'run') === undefined);
    assert.equal(api.namedProfiles.find('Arithmetic', 'debug'), undefined);
  });
});
