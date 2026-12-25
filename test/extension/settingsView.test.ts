import * as assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as vscode from 'vscode';
import type { TestoExports, TestoExtensionApi } from '../../src/extension';
import { folderId } from '../../src/form/model/drafts';
import type { SidebarRow } from '../../src/form/model/sidebarFields';

/** Waits until [check] holds, at most [ms] milliseconds. */
async function until(check: () => boolean | Promise<boolean>, ms = 10000): Promise<void> {
  const end = Date.now() + ms;
  while (!(await check())) {
    if (Date.now() > end) {
      throw new Error('timed out');
    }
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
}

describe('Settings view of the Testo sidebar (S12.4)', () => {
  let api: TestoExtensionApi;
  const folder = vscode.workspace.workspaceFolders?.[0];
  const settingsFolder = path.join(folder?.uri.fsPath ?? '', '.vscode');
  const settingsFolderExisted = fs.existsSync(settingsFolder);
  const configuration = (): vscode.WorkspaceConfiguration => vscode.workspace.getConfiguration('testo', folder?.uri);
  const row = async (key: string): Promise<SidebarRow> => {
    const found = (await api.settingsView.state()).rows.find((each) => each.key === key);
    assert.ok(found, `the view has a ${key} row`);
    return found;
  };

  before(async () => {
    const php = process.env['TESTO_PHP'];
    if (php !== undefined && php !== '') {
      await vscode.workspace.getConfiguration('testo').update('php', php, vscode.ConfigurationTarget.Global);
    }
    const extension = vscode.extensions.getExtension<TestoExports>('Testo.testo-vscode');
    assert.ok(extension, 'the extension is installed');
    api = await (await extension.activate()).api;
  });

  afterEach(async () => {
    for (const key of ['cwd', 'executable', 'runnerOptions', 'reports.junit']) {
      await configuration().update(key, undefined, vscode.ConfigurationTarget.Workspace);
    }
    if (api.configForm.state !== undefined) {
      await api.configForm.receive({ type: 'reload' });
      await vscode.commands.executeCommand('workbench.action.closeAllEditors');
    }
  });

  after(() => {
    if (!settingsFolderExisted) {
      fs.rmSync(settingsFolder, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    }
  });

  // Criterion 19: the eight fields of the folder, the PHP combo box led by the detected PHP.
  it('shows the fields of the workspace folder', async () => {
    const view = await api.settingsView.state();
    assert.equal(view.folder, folder?.uri.toString());
    assert.deepEqual(
      view.rows.map((each) => each.key),
      ['php', 'phpOptions', 'executable', 'config', 'cwd', 'runnerOptions', 'coverage.engine', 'reports.html', 'reports.junit', 'codeLens.run', 'codeLens.history', 'codeLens.coveringTests', 'decorations.testFiles'],
    );
    assert.match((await row('php')).choices?.[0]?.label ?? '', /^Detected: /);
    assert.equal((await row('executable')).value, 'vendor/bin/testo');
  });

  // Criterion 21: a change is written to the folder, and an empty text removes the key.
  it('writes a change to the folder and removes a key left empty', async () => {
    await api.settingsView.receive({ type: 'set', key: 'cwd', value: ' tests ' });
    assert.equal(configuration().inspect('cwd')?.workspaceValue, 'tests');
    await api.settingsView.receive({ type: 'set', key: 'runnerOptions', value: '--suite Unit "--group=a b"' });
    assert.deepEqual(configuration().inspect('runnerOptions')?.workspaceValue, ['--suite', 'Unit', '--group=a b']);
    await api.settingsView.receive({ type: 'set', key: 'reports.junit', value: false });
    assert.equal(configuration().inspect('reports.junit')?.workspaceValue, false);
    await api.settingsView.receive({ type: 'set', key: 'cwd', value: '' });
    assert.equal(configuration().inspect('cwd')?.workspaceValue, undefined);
  });

  // Criterion 22: an invalid value is kept as typed, with its reason, and nothing is written.
  it('keeps an invalid value with its reason and writes nothing', async () => {
    await api.settingsView.receive({ type: 'set', key: 'runnerOptions', value: '--group="a' });
    assert.equal(configuration().inspect('runnerOptions')?.workspaceValue, undefined);
    assert.deepEqual(await row('runnerOptions'), { ...(await row('runnerOptions')), value: '--group="a', problem: 'A quote is not closed.' });
    await api.settingsView.receive({ type: 'set', key: 'runnerOptions', value: '--group=a' });
    assert.equal((await row('runnerOptions')).problem, undefined);
    assert.deepEqual(configuration().inspect('runnerOptions')?.workspaceValue, ['--group=a']);
  });

  // Criterion 23: a setting changed outside the view shows in it.
  it('shows a setting changed outside', async () => {
    await configuration().update('executable', 'bin/testo', vscode.ConfigurationTarget.Workspace);
    await until(async () => (await row('executable')).value === 'bin/testo');
  });

  // Criterion 23: an outside change of a field whose edit was refused shows, and the reason goes.
  it('shows an outside change of a field whose edit was refused', async () => {
    await api.settingsView.receive({ type: 'set', key: 'runnerOptions', value: '--group="a' });
    assert.equal((await row('runnerOptions')).problem, 'A quote is not closed.');
    await configuration().update('runnerOptions', ['--suite', 'Unit'], vscode.ConfigurationTarget.Workspace);
    await until(async () => (await row('runnerOptions')).value === '--suite Unit');
    assert.equal((await row('runnerOptions')).problem, undefined);
  });

  // Criterion 24: «All options…» opens the run configuration form at the folder defaults.
  it('opens the run configuration form at the folder defaults', async () => {
    await api.settingsView.receive({ type: 'allOptions' });
    assert.equal(api.configForm.state?.view().selected, folderId(folder?.uri.toString() ?? ''));
  });
});
