import * as assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as vscode from 'vscode';
import type { TestoExports, TestoExtensionApi } from '../../src/extension';
import { folderId } from '../../src/form/model/drafts';
import type { InfectionOptionRow } from '../../src/form/model/infectionFields';
import { activateTesto } from './testItems';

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

  // Criterion 5: a value the folder settings refuse to take, here as settings.json does not parse, stays in the field
  // with VS Code's reason, and nothing is written.
  it('keeps the typed value with the reason when the write fails', async () => {
    const settingsFile = path.join(settingsFolder, 'settings.json');
    const before = fs.existsSync(settingsFile) ? fs.readFileSync(settingsFile, 'utf8') : undefined;
    const broken = '{\n  "testo.infection.threads": "4",\n  not json\n}\n';
    fs.mkdirSync(settingsFolder, { recursive: true });
    fs.writeFileSync(settingsFile, broken);
    try {
      await until(() => configuration().get('infection.threads') === '4');
      await api.infectionOptions.receive({ type: 'set', key: 'infection.threads', value: '8' });
      assert.equal(row('infection.threads').value, '8');
      assert.ok((row('infection.threads').problem ?? '') !== '', 'the reason is shown');
      assert.equal(fs.readFileSync(settingsFile, 'utf8'), broken, 'nothing is written');
    } finally {
      if (before === undefined) {
        fs.rmSync(settingsFile, { force: true });
      } else {
        fs.writeFileSync(settingsFile, before);
      }
      await until(() => configuration().inspect('infection.threads')?.workspaceValue === undefined);
    }
  });

  // Criterion 7: «Edit Infection Options…» opens the S11 form at the folder defaults.
  it('opens the form at the folder defaults', async () => {
    await api.infectionOptions.receive({ type: 'allOptions' });
    assert.equal(api.configForm.state?.view().selected, folderId(folder?.uri.toString() ?? ''));
  });
});

/** A preset that sets Infection options, as PhpStorm writes them (`infection_*` of TestoRunnerSettings). */
const MUTATION_PRESET = `<component name="ProjectRunConfigurationManager">
  <configuration default="false" name="Mutation preset" type="TestoRunConfiguration">
    <TestoRunnerSettings infection_scope="git-lines" infection_threads="4" infection_with_uncovered="true">
    </TestoRunnerSettings>
    <method v="2" />
  </configuration>
</component>
`;

// S17 criterion 8: while a preset is active, its values show disabled under a note; Edit opens its file; a set writes
// nothing to the folder.
describe('«Infection Options» with an active preset (S17.2)', () => {
  let api: TestoExtensionApi;
  const folder = vscode.workspace.workspaceFolders?.[0];
  const root = folder?.uri.fsPath ?? '';
  const presetsFolder = path.join(root, '.run');
  const presetsFolderExisted = fs.existsSync(presetsFolder);
  const presetFile = path.join(presetsFolder, 'Mutation.run.xml');
  const configuration = (): vscode.WorkspaceConfiguration => vscode.workspace.getConfiguration('testo', folder?.uri);

  before(async function () {
    this.timeout(60000);
    api = await activateTesto();
    await api.presetsFound;
    fs.mkdirSync(presetsFolder, { recursive: true });
    fs.writeFileSync(presetFile, MUTATION_PRESET);
    await until(() => api.runPresets.list.some((each) => each.name === 'Mutation preset'), 15000);
    assert.ok(folder !== undefined);
    await api.runPresets.setActive(folder, '.run/Mutation.run.xml');
  });

  after(async () => {
    if (folder !== undefined) {
      await api.runPresets.setActive(folder, undefined);
    }
    fs.rmSync(presetsFolderExisted ? presetFile : presetsFolder, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    await until(() => !api.runPresets.list.some((each) => each.name === 'Mutation preset'), 15000);
    await vscode.commands.executeCommand('workbench.action.closeAllEditors');
  });

  it('shows the preset\'s values disabled under the note, opens its file on Edit, and writes nothing', async () => {
    await until(() => api.infectionOptions.state().note !== undefined);
    const view = api.infectionOptions.state();
    assert.equal(view.note, 'Preset «Mutation preset» is active: its Infection options apply. Edit them in Settings.');
    assert.deepEqual(
      view.rows.map((each) => [each.key, each.value, each.disabled]),
      [
        ['infection.scope', 'git-lines', true],
        ['infection.gitDiffBase', '', true],
        ['infection.threads', '4', true],
        ['infection.onlyCoveringTestCases', false, true],
        ['infection.withUncovered', true, true],
        ['infection.timeoutsAsEscaped', false, true],
      ],
    );

    await api.infectionOptions.receive({ type: 'set', key: 'infection.threads', value: '8' });
    assert.equal(configuration().inspect('infection.threads')?.workspaceValue, undefined, 'a set writes nothing');
    assert.equal(api.infectionOptions.state().rows.find((each) => each.key === 'infection.threads')?.value, '4');

    await api.infectionOptions.receive({ type: 'allOptions' });
    assert.equal(vscode.window.activeTextEditor?.document.uri.fsPath, vscode.Uri.file(presetFile).fsPath, 'Edit opens the preset file');
  });
});
