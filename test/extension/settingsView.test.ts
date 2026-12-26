import * as assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as vscode from 'vscode';
import type { TestoExports, TestoExtensionApi } from '../../src/extension';
import { folderId } from '../../src/form/model/drafts';
import type { SidebarRow } from '../../src/form/model/sidebarFields';
import { activateTesto } from './testItems';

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
    for (const key of ['config', 'coverage.level', 'coverage.engine', 'phpInterpreters']) {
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

  // S14 criterion 20: PHP, config, coverage engine and level, the filters, then the editor switches.
  it('shows the fields of the workspace folder', async () => {
    const view = await api.settingsView.state();
    assert.equal(view.folder, folder?.uri.toString());
    assert.deepEqual(
      view.rows.map((each) => each.key),
      ['php', 'config', 'coverage.engine', 'coverage.level', 'types', 'suites', 'groups', 'excludeGroups', 'codeLens.run', 'codeLens.history', 'codeLens.coveringTests', 'decorations.testFiles'],
    );
    assert.match((await row('php')).choices?.[0]?.label ?? '', /^Detected: /);
    assert.equal((await row('coverage.level')).value, 'auto');
  });

  // S12 criterion 21: a change is written to the folder, and an empty text removes the key.
  it('writes a change to the folder and removes a key left empty', async () => {
    await api.settingsView.receive({ type: 'set', key: 'config', value: ' testo.php ' });
    assert.equal(configuration().inspect('config')?.workspaceValue, 'testo.php');
    await api.settingsView.receive({ type: 'set', key: 'coverage.level', value: 'branch' });
    assert.equal(configuration().inspect('coverage.level')?.workspaceValue, 'branch');
    await api.settingsView.receive({ type: 'set', key: 'config', value: '' });
    assert.equal(configuration().inspect('config')?.workspaceValue, undefined);
  });

  // S12 criterion 22: an invalid value is kept as typed, with its reason, and nothing is written.
  it('keeps an invalid value with its reason and writes nothing', async () => {
    await api.settingsView.receive({ type: 'set', key: 'coverage.level', value: 'full' });
    assert.equal(configuration().inspect('coverage.level')?.workspaceValue, undefined);
    assert.deepEqual(await row('coverage.level'), { ...(await row('coverage.level')), value: 'full', problem: 'full is not one of auto, line, branch, path.' });
    await api.settingsView.receive({ type: 'set', key: 'coverage.level', value: 'line' });
    assert.equal((await row('coverage.level')).problem, undefined);
    assert.equal(configuration().inspect('coverage.level')?.workspaceValue, 'line');
  });

  // S12 criterion 23: a setting changed outside the view shows in it.
  it('shows a setting changed outside', async () => {
    await configuration().update('config', 'tests/testo.php', vscode.ConfigurationTarget.Workspace);
    await until(async () => (await row('config')).value === 'tests/testo.php');
  });

  // S12 criterion 23: an outside change of a field whose edit was refused shows, and the reason goes.
  it('shows an outside change of a field whose edit was refused', async () => {
    await api.settingsView.receive({ type: 'set', key: 'coverage.level', value: 'full' });
    assert.equal((await row('coverage.level')).problem, 'full is not one of auto, line, branch, path.');
    await configuration().update('coverage.level', 'path', vscode.ConfigurationTarget.Workspace);
    await until(async () => (await row('coverage.level')).value === 'path');
    assert.equal((await row('coverage.level')).problem, undefined);
  });

  // S14 criterion 23: the filters belong to presets.
  it('disables the filters on «Default», with the hint under Filter, and writes no filter', async () => {
    const view = await api.settingsView.state();
    assert.equal(view.preset, '');
    assert.equal(view.notes.Filter, 'Filters belong to a preset.');
    assert.deepEqual(
      view.rows.filter((each) => each.disabled === true).map((each) => each.key),
      ['types', 'suites', 'groups', 'excludeGroups'],
    );
    await api.settingsView.receive({ type: 'set', key: 'groups', value: ['arithmetic'] });
    assert.equal(configuration().inspect('groups')?.workspaceValue, undefined);
  });

  // S12 criterion 24: «All options…» opens the run configuration form at the folder defaults.
  it('opens the run configuration form at the folder defaults', async () => {
    await api.settingsView.receive({ type: 'allOptions' });
    assert.equal(api.configForm.state?.view().selected, folderId(folder?.uri.toString() ?? ''));
  });
});

/** A preset as PhpStorm writes it: an interpreter by name, a config file, PCov at line level and a group filter. */
const DOCKER = `<component name="ProjectRunConfigurationManager">
  <configuration default="false" name="Docker preset" type="TestoRunConfiguration">
    <CommandLine>
      <PhpTestInterpreterSettings>
        <option name="interpreterName" value="PHP in Docker" />
      </PhpTestInterpreterSettings>
    </CommandLine>
    <TestoRunnerSettings configuration_file="$PROJECT_DIR$/testo.php" use_alternative_configuration_file="true" coverage_level="line">
      <option name="coverageEngine" value="PCov" />
      <groups>
        <option value="arithmetic" />
        <option value="db, write" />
      </groups>
    </TestoRunnerSettings>
    <method v="2" />
  </configuration>
</component>
`;

const PLAIN = `<component name="ProjectRunConfigurationManager">
  <configuration default="false" name="All tests" type="TestoRunConfiguration">
    <method v="2" />
  </configuration>
</component>
`;

describe('Preset dropdown and quick options of the Settings view (S14.3)', () => {
  let api: TestoExtensionApi;
  const folder = vscode.workspace.workspaceFolders?.[0];
  const root = folder?.uri.fsPath ?? '';
  const presetsFolder = path.join(root, '.run');
  const settingsFolder = path.join(root, '.vscode');
  const settingsFolderExisted = fs.existsSync(settingsFolder);
  const configuration = (): vscode.WorkspaceConfiguration => vscode.workspace.getConfiguration('testo', folder?.uri);
  const row = async (key: string): Promise<SidebarRow> => {
    const found = (await api.settingsView.state()).rows.find((each) => each.key === key);
    assert.ok(found, `the view has a ${key} row`);
    return found;
  };

  before(async function () {
    this.timeout(60000);
    api = await activateTesto();
    await api.presetsFound;
    fs.mkdirSync(presetsFolder, { recursive: true });
    fs.writeFileSync(path.join(presetsFolder, 'Docker.run.xml'), DOCKER);
    fs.writeFileSync(path.join(presetsFolder, 'All.run.xml'), PLAIN);
    await until(() => api.runPresets.list.length === 2, 15000);
  });

  afterEach(async () => {
    if (folder !== undefined) {
      await api.runPresets.setActive(folder, undefined);
    }
    await configuration().update('phpInterpreters', undefined, vscode.ConfigurationTarget.Workspace);
    await configuration().update('php', undefined, vscode.ConfigurationTarget.Workspace);
    await vscode.commands.executeCommand('workbench.action.closeAllEditors');
  });

  after(async () => {
    fs.rmSync(presetsFolder, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    await until(() => api.runPresets.list.length === 0, 15000);
    if (!settingsFolderExisted) {
      fs.rmSync(settingsFolder, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    }
  });

  // Criterion 9: «Default», then the folder's presets by name.
  it('lists the presets of the folder by name after «Default»', async () => {
    const view = await api.settingsView.state();
    assert.deepEqual(view.presets, [
      { name: 'All tests', relativePath: '.run/All.run.xml' },
      { name: 'Docker preset', relativePath: '.run/Docker.run.xml' },
    ]);
    assert.equal(view.preset, '');
  });

  // Criteria 10, 11: a chosen preset is shown with its values and becomes the folder's active preset.
  it('shows a chosen preset with its values and makes it active', async () => {
    await api.settingsView.receive({ type: 'choosePreset', preset: '.run/Docker.run.xml' });
    const view = await api.settingsView.state();
    assert.equal(view.preset, '.run/Docker.run.xml');
    assert.equal(folder === undefined ? undefined : api.runPresets.activeOf(folder)?.relativePath, '.run/Docker.run.xml');
    assert.deepEqual(view.notes, {});
    assert.match(String((await row('config')).value), /^[^$].*\/testo\.php$/, 'the macro is replaced by the folder');
    assert.equal((await row('coverage.engine')).value, 'pcov');
    assert.equal((await row('coverage.level')).value, 'line');
    assert.deepEqual((await row('groups')).value, ['arithmetic', 'db, write']);
    assert.equal((await row('groups')).disabled, true);
    await api.settingsView.receive({ type: 'choosePreset', preset: '' });
    assert.equal((await api.settingsView.state()).preset, '');
    assert.equal(folder === undefined ? undefined : api.runPresets.activeOf(folder), undefined);
  });

  // Criterion 11: the view shows the active preset, and «Default» once its file is gone.
  it('shows «Default» once the active preset’s file is deleted', async function () {
    this.timeout(30000);
    await api.settingsView.receive({ type: 'choosePreset', preset: '.run/All.run.xml' });
    assert.equal((await api.settingsView.state()).preset, '.run/All.run.xml');
    fs.rmSync(path.join(presetsFolder, 'All.run.xml'));
    await until(() => api.runPresets.list.length === 1, 15000);
    assert.equal((await api.settingsView.state()).preset, '');
    fs.writeFileSync(path.join(presetsFolder, 'All.run.xml'), PLAIN);
    await until(() => api.runPresets.list.length === 2, 15000);
  });

  // Criterion 21: the PHP field names the preset's interpreter, and a picked path is mapped in testo.phpInterpreters.
  it('maps the preset’s interpreter name to a picked PHP in testo.phpInterpreters, not in the file', async () => {
    await configuration().update('php', path.join(root, 'folder-php'), vscode.ConfigurationTarget.Workspace);
    await api.settingsView.receive({ type: 'choosePreset', preset: '.run/Docker.run.xml' });
    assert.equal((await row('php')).value, '', 'the «name → …» entry is shown, not the folder PHP');
    assert.equal((await row('php')).choices?.[0]?.label, 'PHP in Docker → pick a PHP');
    const php = path.join(root, 'bin', 'php');
    await api.settingsView.receive({ type: 'set', key: 'php', value: php });
    assert.deepEqual(configuration().inspect('phpInterpreters')?.workspaceValue, { 'PHP in Docker': php });
    assert.equal(configuration().inspect('php')?.workspaceValue, path.join(root, 'folder-php'), 'the folder PHP is left as it was');
    assert.equal((await row('php')).choices?.[0]?.label, `PHP in Docker → ${php}`);
    assert.equal(fs.readFileSync(path.join(presetsFolder, 'Docker.run.xml'), 'utf8'), DOCKER);
  });

  // Criterion 24: «All options…» on a preset opens its file.
  it('opens the shown preset’s file from «All options…»', async () => {
    await api.settingsView.receive({ type: 'choosePreset', preset: '.run/Docker.run.xml' });
    await api.settingsView.receive({ type: 'allOptions' });
    await until(() => vscode.window.activeTextEditor?.document.uri.fsPath === path.join(presetsFolder, 'Docker.run.xml'), 10000);
  });
});
