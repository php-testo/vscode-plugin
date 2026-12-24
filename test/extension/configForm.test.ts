import * as assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as vscode from 'vscode';
import type { TestoExports, TestoExtensionApi } from '../../src/extension';
import type { FormView } from '../../src/form/model/formModel';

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

describe('Testo run configuration form (S11.2)', () => {
  let api: TestoExtensionApi;
  const folder = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath ?? '';
  const settingsFolder = path.join(folder, '.vscode');
  const settingsFolderExisted = fs.existsSync(settingsFolder);
  const configuration = (): vscode.WorkspaceConfiguration => vscode.workspace.getConfiguration('testo');
  const view = (): FormView => {
    const model = api.configForm.state;
    assert.ok(model, 'the form is open');
    return model.view();
  };
  const entry = (label: string): string => {
    const found = view().entries.find((each) => each.label === label && each.detail !== 'Folder defaults');
    assert.ok(found, `the form lists ${label}`);
    return found.id;
  };

  before(async () => {
    const php = process.env['TESTO_PHP'];
    if (php !== undefined && php !== '') {
      await configuration().update('php', php, vscode.ConfigurationTarget.Global);
    }
    const extension = vscode.extensions.getExtension<TestoExports>('Testo.testo-vscode');
    assert.ok(extension, 'the extension is installed');
    api = await (await extension.activate()).api;
    await api.discovered;
  });

  afterEach(async () => {
    // Drops the edits first, so closing the tab asks nothing (criterion 22).
    if (api.configForm.state !== undefined) {
      await api.configForm.receive({ type: 'reload' });
      await vscode.commands.executeCommand('workbench.action.closeAllEditors');
      await until(() => api.configForm.state === undefined);
    }
    await configuration().update('profiles', undefined, vscode.ConfigurationTarget.Workspace);
    await configuration().update('runnerOptions', undefined, vscode.ConfigurationTarget.Workspace);
  });

  after(() => {
    if (!settingsFolderExisted) {
      fs.rmSync(settingsFolder, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    }
  });

  // Criterion 11: the command opens the folder defaults; the gear of a named profile opens that profile.
  it('opens at the folder defaults from the command and at the profile from its gear', async () => {
    await configuration().update('profiles', [{ name: 'Arithmetic', kinds: ['run'], groups: ['arithmetic'] }], vscode.ConfigurationTarget.Workspace);
    await until(() => api.namedProfiles.find('Arithmetic', 'run') !== undefined);

    await vscode.commands.executeCommand('testo.editRunConfigurations');
    const selected = view().entries.find((each) => each.id === view().selected);
    assert.equal(selected?.detail, 'Folder defaults');
    assert.equal(view().header, undefined, 'folder defaults have no Name and Kinds');

    api.namedProfiles.find('Arithmetic', 'run')?.configureHandler?.();
    assert.equal(view().selected, entry('Arithmetic'));
    assert.equal(view().header?.name, 'Arithmetic');
    assert.ok(view().groups.includes('arithmetic'), 'the Group names come from the test tree (criterion 14)');
  });

  // Criteria 16, 18: a new profile is «Unnamed» with all four kinds and goes to the workspace list; folder defaults go
  // to the folder, and a profile the user did not touch keeps its keys.
  it('saves a new profile to the workspace list and a folder default to the folder', async () => {
    await configuration().update('profiles', [{ name: 'Kept', kinds: ['run'], groups: ['arithmetic'], custom: 1 }], vscode.ConfigurationTarget.Workspace);
    await vscode.commands.executeCommand('testo.editRunConfigurations');
    const folderEntry = view().selected;

    await api.configForm.receive({ type: 'setField', id: folderEntry, key: 'runnerOptions', value: ['--no-progress'] });
    await api.configForm.receive({ type: 'add' });
    const added = entry('Unnamed');
    assert.deepEqual(view().header?.kinds, ['run', 'debug', 'coverage', 'mutation']);
    await api.configForm.receive({ type: 'setField', id: added, key: 'groups', value: ['arithmetic'] });
    assert.ok(view().dirty);
    await api.configForm.receive({ type: 'save' });

    assert.equal(view().dirty, false);
    assert.equal(view().saveError, undefined);
    assert.deepEqual(configuration().inspect('runnerOptions')?.workspaceValue, ['--no-progress']);
    const saved = configuration().inspect<{ name: string }[]>('profiles')?.workspaceValue ?? [];
    assert.deepEqual(saved[0], { name: 'Kept', kinds: ['run'], groups: ['arithmetic'], custom: 1 });
    assert.equal(saved[1]?.name, 'Unnamed');
  });

  // Criteria 17, 19: an invalid field disables Save and Run; a profile without the run kind cannot be run.
  it('disables Save and Run for an invalid profile and Run for a profile without the run kind', async () => {
    await configuration().update('profiles', [{ name: 'Debugging', kinds: ['debug'] }], vscode.ConfigurationTarget.Workspace);
    await vscode.commands.executeCommand('testo.editRunConfigurations');
    const id = entry('Debugging');
    await api.configForm.receive({ type: 'select', id });
    assert.ok(view().runDisabled !== undefined, 'Run is disabled without the run kind');

    await api.configForm.receive({ type: 'setName', id, name: '' });
    assert.equal(view().canSave, false);
    assert.ok(view().header?.nameError !== undefined);
    await api.configForm.receive({ type: 'save' });
    assert.equal((configuration().inspect<{ name: string }[]>('profiles')?.workspaceValue ?? [])[0]?.name, 'Debugging', 'nothing is written');
  });

  // Criterion 21: without edits the form follows an outside change; with edits it says so and keeps them.
  it('follows a change made outside the form, or flags it while there are edits', async () => {
    await configuration().update('profiles', [{ name: 'First', kinds: ['run'] }], vscode.ConfigurationTarget.Workspace);
    await vscode.commands.executeCommand('testo.editRunConfigurations');
    entry('First');

    await configuration().update('profiles', [{ name: 'Second', kinds: ['run'] }], vscode.ConfigurationTarget.Workspace);
    await until(() => view().entries.some((each) => each.label === 'Second'));
    assert.equal(view().outsideChange, false);

    await api.configForm.receive({ type: 'setName', id: entry('Second'), name: 'Edited' });
    await configuration().update('profiles', [{ name: 'Third', kinds: ['run'] }], vscode.ConfigurationTarget.Workspace);
    await until(() => view().outsideChange);
    entry('Edited');

    await api.configForm.receive({ type: 'reload' });
    entry('Third');
    assert.equal(view().dirty, false);
  });

  // Criterion 19: Run saves, waits for the profile, then runs it with its filter.
  it('saves and runs the shown profile', async function () {
    this.timeout(120000);
    await vscode.commands.executeCommand('testo.editRunConfigurations');
    await api.configForm.receive({ type: 'add' });
    const id = entry('Unnamed');
    await api.configForm.receive({ type: 'setName', id, name: 'From form' });
    await api.configForm.receive({ type: 'setField', id, key: 'groups', value: ['arithmetic'] });

    await api.configForm.receive({ type: 'run' });

    assert.ok(api.namedProfiles.find('From form', 'run'), 'the saved profile exists');
    const html = api.latestReports().find((report) => report.format === 'html');
    assert.ok(html, 'the run wrote its reports');
    const runFolder = path.dirname(path.dirname(html.path));
    const record = JSON.parse(fs.readFileSync(path.join(runFolder, 'run.json'), 'utf8')) as { processes: { command: string[] }[] };
    const command = record.processes[0]?.command ?? [];
    assert.equal(command[command.indexOf('--group') + 1], 'arithmetic');
  });
});
