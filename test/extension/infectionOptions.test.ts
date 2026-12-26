import * as assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as vscode from 'vscode';
import type { TestoExports, TestoExtensionApi } from '../../src/extension';
import { folderId } from '../../src/form/model/drafts';
import type { InfectionOptionRow } from '../../src/form/model/infectionFields';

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

describe('«Infection Options» of the Mutations container (S17.1)', () => {
  let api: TestoExtensionApi;
  const folder = vscode.workspace.workspaceFolders?.[0];
  const settingsFolder = path.join(folder?.uri.fsPath ?? '', '.vscode');
  const settingsFolderExisted = fs.existsSync(settingsFolder);
  const configuration = (): vscode.WorkspaceConfiguration => vscode.workspace.getConfiguration('testo', folder?.uri);
  const row = (key: string): InfectionOptionRow => {
    const found = api.infectionOptions.state().rows.find((each) => each.key === key);
    assert.ok(found, `the view has a ${key} row`);
    return found;
  };

  before(async () => {
    const extension = vscode.extensions.getExtension<TestoExports>('Testo.testo-vscode');
    assert.ok(extension, 'the extension is installed');
    api = await (await extension.activate()).api;
  });

  afterEach(async () => {
    for (const key of ['infection.scope', 'infection.gitDiffBase', 'infection.threads', 'infection.withUncovered']) {
      await configuration().update(key, undefined, vscode.ConfigurationTarget.Workspace);
    }
    if (api.configForm.state !== undefined) {
      await api.configForm.receive({ type: 'reload' });
    }
    await vscode.commands.executeCommand('workbench.action.closeAllEditors');
  });

  after(() => {
    if (!settingsFolderExisted) {
      fs.rmSync(settingsFolder, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    }
  });

  // Criteria 2, 3: the rows of the one folder, which needs no picker.
  it('shows the Infection options of the workspace folder', () => {
    const view = api.infectionOptions.state();
    assert.equal(view.folder, folder?.uri.toString());
    assert.equal(view.folders.length, 1);
    assert.deepEqual(
      view.rows.map((each) => [each.label, each.value]),
      [['Mutate', 'covered'], ['Git base', ''], ['Threads', ''], ['--only-covering-test-cases', false], ['--with-uncovered', false], ['--with-timeouts', false]],
    );
  });

  // Criterion 4: a change is written to the folder, and an empty Git base removes the key.
  it('writes a change to the folder and removes an empty Git base', async () => {
    await api.infectionOptions.receive({ type: 'set', key: 'infection.scope', value: 'git-lines' });
    await api.infectionOptions.receive({ type: 'set', key: 'infection.gitDiffBase', value: ' origin/main ' });
    await api.infectionOptions.receive({ type: 'set', key: 'infection.threads', value: 'max' });
    await api.infectionOptions.receive({ type: 'set', key: 'infection.withUncovered', value: true });
    assert.equal(configuration().inspect('infection.scope')?.workspaceValue, 'git-lines');
    assert.equal(configuration().inspect('infection.gitDiffBase')?.workspaceValue, 'origin/main');
    assert.equal(configuration().inspect('infection.threads')?.workspaceValue, 'max');
    assert.equal(configuration().inspect('infection.withUncovered')?.workspaceValue, true);
    assert.deepEqual(row('infection.scope').value, 'git-lines');

    await api.infectionOptions.receive({ type: 'set', key: 'infection.gitDiffBase', value: '' });
    assert.equal(configuration().inspect('infection.gitDiffBase')?.workspaceValue, undefined);
  });

  // Criterion 5: an invalid threads value is kept with its reason and writes nothing.
  it('keeps an invalid threads value with its reason', async () => {
    await api.infectionOptions.receive({ type: 'set', key: 'infection.threads', value: '4' });
    await api.infectionOptions.receive({ type: 'set', key: 'infection.threads', value: 'many' });
    assert.equal(configuration().inspect('infection.threads')?.workspaceValue, '4');
    assert.equal(row('infection.threads').value, 'many');
    assert.equal(row('infection.threads').problem, 'Threads is empty, max or a whole number from 1.');
  });

  // Criteria 2, 6: a change made elsewhere shows, and a threads value outside IDEA's list is offered after it.
  it('shows a change made outside the view', async () => {
    await api.infectionOptions.receive({ type: 'set', key: 'infection.threads', value: 'many' });
    await configuration().update('infection.threads', '16', vscode.ConfigurationTarget.Workspace);
    await until(() => row('infection.threads').value === '16');
    assert.equal(row('infection.threads').problem, undefined);
    assert.deepEqual(row('infection.threads').choices?.at(-1), { value: '16', label: '16' });
  });

  // Criterion 7: «Edit Infection Options…» opens the S11 form at the folder defaults.
  it('opens the form at the folder defaults', async () => {
    await api.infectionOptions.receive({ type: 'allOptions' });
    assert.equal(api.configForm.state?.view().selected, folderId(folder?.uri.toString() ?? ''));
  });
});
