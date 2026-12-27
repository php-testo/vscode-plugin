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
    for (const key of ['config', 'coverage.level', 'coverage.engine', 'phpInterpreters', 'filter.groups']) {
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

  // S20 criterion 1: the filters of «Default» are the folder's testo.filter.* keys.
  it('writes a filter edited on «Default» to its testo.filter.* key, with the note under Filter', async () => {
    const view = await api.settingsView.state();
    assert.equal(view.preset, '');
    assert.equal(view.notes.Filter, 'Applies when the whole folder runs');
    await api.settingsView.receive({ type: 'set', key: 'groups', value: ['arithmetic', 'db, write'] });
    assert.deepEqual(configuration().inspect('filter.groups')?.workspaceValue, ['arithmetic', 'db, write']);
    await until(async () => JSON.stringify((await row('groups')).value) === JSON.stringify(['arithmetic', 'db, write']));
    await api.settingsView.receive({ type: 'set', key: 'groups', value: [] });
    assert.equal(configuration().inspect('filter.groups')?.workspaceValue, undefined);
  });

  // S20 criteria 6, 7, 9: Suites offers the config's suite names and follows an edit of the config file.
  it('offers the suite names of testo.php and the Testo types, and follows a config edit', async () => {
    const offered = async (key: string): Promise<string[]> => ((await row(key)).choices ?? []).map((choice) => choice.value);
    assert.deepEqual(await offered('suites'), ['Unit', 'Sources']);
    assert.deepEqual((await offered('types')).slice(0, 3), ['test', 'inline', 'bench']);
    const config = path.join(folder?.uri.fsPath ?? '', 'testo.php');
    const original = fs.readFileSync(config, 'utf8');
    try {
      fs.writeFileSync(config, original.replace('suites: [', "suites: [ new SuiteConfig('Extra', ['missing']),"));
      await until(async () => JSON.stringify(await offered('suites')) === JSON.stringify(['Extra', 'Unit', 'Sources']));
    } finally {
      fs.writeFileSync(config, original);
    }
    await until(async () => JSON.stringify(await offered('suites')) === JSON.stringify(['Unit', 'Sources']));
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
    assert.equal((await api.settingsView.state()).preset, '', '«Default» stays active (#634)');
  });

  /** Puts [fake] in place of vscode.window's [name] until the returned function is called. */
  function stubWindow(name: 'showInputBox' | 'showWarningMessage', fake: (...args: never[]) => unknown): () => void {
    const window = vscode.window as unknown as Record<string, unknown>;
    const original = window[name];
    window[name] = fake;
    return () => {
      window[name] = original;
    };
  }

  const dockerFile = (): string => fs.readFileSync(path.join(presetsFolder, 'Docker.run.xml'), 'utf8');

  // S14.4, criteria 13, 14: an edit of a preset waits for Save, which writes only what changed.
  it('marks an edited preset and writes its edits on Save, the rest of the file kept', async function () {
    this.timeout(30000);
    await api.settingsView.receive({ type: 'choosePreset', preset: '.run/Docker.run.xml' });
    await api.settingsView.receive({ type: 'set', key: 'groups', value: ['arithmetic', 'db, write', 'slow'] });
    let view = await api.settingsView.state();
    assert.equal(view.edited, true);
    assert.deepEqual((await row('groups')).value, ['arithmetic', 'db, write', 'slow']);
    assert.equal(dockerFile(), DOCKER, 'nothing is written before Save');

    await api.settingsView.receive({ type: 'save' });
    view = await api.settingsView.state();
    assert.equal(view.edited, false);
    assert.equal(dockerFile(), DOCKER.replace('        <option value="db, write" />\n', '        <option value="db, write" />\n        <option value="slow" />\n'));
    fs.writeFileSync(path.join(presetsFolder, 'Docker.run.xml'), DOCKER);
    await until(async () => JSON.stringify((await row('groups')).value) === JSON.stringify(['arithmetic', 'db, write']), 15000);
  });

  // S14.4, criterion 17: leaving an edited preset asks; Cancel stays, Discard drops the edits.
  it('asks before it leaves an edited preset', async () => {
    await api.settingsView.receive({ type: 'choosePreset', preset: '.run/Docker.run.xml' });
    await api.settingsView.receive({ type: 'set', key: 'coverage.level', value: 'path' });
    const asked: string[] = [];
    let answer: string | undefined;
    const restore = stubWindow('showWarningMessage', ((message: string) => {
      asked.push(message);
      return Promise.resolve(answer);
    }));
    try {
      await api.settingsView.receive({ type: 'choosePreset', preset: '' });
      assert.equal((await api.settingsView.state()).preset, '.run/Docker.run.xml', 'Cancel keeps the preset shown');
      assert.equal((await api.settingsView.state()).edited, true);
      answer = 'Discard';
      await api.settingsView.receive({ type: 'choosePreset', preset: '' });
    } finally {
      restore();
    }
    assert.deepEqual(asked, ['Save changes to «Docker preset»?', 'Save changes to «Docker preset»?']);
    assert.equal((await api.settingsView.state()).preset, '');
    assert.equal(dockerFile(), DOCKER);
  });

  // S14.4, criterion 18: a change on disk shows at once, or with Reload while edited.
  it('keeps the edits when the file changes on disk, and shows the file on Reload', async function () {
    this.timeout(30000);
    await api.settingsView.receive({ type: 'choosePreset', preset: '.run/Docker.run.xml' });
    await api.settingsView.receive({ type: 'set', key: 'groups', value: ['slow'] });
    fs.writeFileSync(path.join(presetsFolder, 'Docker.run.xml'), DOCKER.replace('coverage_level="line"', 'coverage_level="branch"'));
    await until(async () => (await api.settingsView.state()).changedOnDisk, 15000);
    assert.deepEqual((await row('groups')).value, ['slow'], 'the edits are kept');
    await api.settingsView.receive({ type: 'reload' });
    assert.equal((await api.settingsView.state()).edited, false);
    assert.equal((await row('coverage.level')).value, 'branch');
    fs.writeFileSync(path.join(presetsFolder, 'Docker.run.xml'), DOCKER);
    await until(async () => (await row('coverage.level')).value === 'line', 15000);
  });

  // S14.4, criteria 15, 16: Save As… makes a new preset in .run and shows it; Delete asks and shows «Default».
  it('saves the shown preset as a new one, refusing a taken name, and deletes it after Yes', async function () {
    this.timeout(30000);
    await api.settingsView.receive({ type: 'choosePreset', preset: '.run/Docker.run.xml' });
    await api.settingsView.receive({ type: 'set', key: 'groups', value: ['slow'] });
    let refusal: unknown;
    const restoreInput = stubWindow('showInputBox', (async (options: vscode.InputBoxOptions) => {
      refusal = await options.validateInput?.('Docker preset');
      return 'Slow copy';
    }));
    try {
      await api.settingsView.receive({ type: 'saveAs' });
    } finally {
      restoreInput();
    }
    assert.equal(refusal, 'A preset of this folder is already named «Docker preset».');
    const copy = path.join(presetsFolder, 'Slow copy.run.xml');
    const written = fs.readFileSync(copy, 'utf8');
    assert.match(written, /name="Slow copy"/);
    assert.match(written, /<option value="slow" \/>/);
    assert.match(written, /PHP in Docker/);
    assert.equal(dockerFile(), DOCKER, 'the edited preset keeps its file');
    assert.equal((await api.settingsView.state()).preset, '.run/Slow copy.run.xml');

    const asked: string[] = [];
    const restoreWarning = stubWindow('showWarningMessage', ((message: string) => {
      asked.push(message);
      return Promise.resolve('Yes');
    }));
    try {
      await api.settingsView.receive({ type: 'delete' });
    } finally {
      restoreWarning();
    }
    assert.deepEqual(asked, ['Delete preset «Slow copy» (.run/Slow copy.run.xml)?']);
    assert.equal(fs.existsSync(copy), false);
    assert.equal((await api.settingsView.state()).preset, '');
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
    await api.settingsView.receive({ type: 'choosePreset', preset: '' });
    assert.equal((await api.settingsView.state()).preset, '');
    assert.equal(folder === undefined ? undefined : api.runPresets.activeOf(folder), undefined);
  });

  // Criterion 11: the view shows the active preset, and «Default» once its file is gone, also when the file comes back.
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
