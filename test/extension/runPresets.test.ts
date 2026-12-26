import * as assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as vscode from 'vscode';
import type { TestoExtensionApi } from '../../src/extension';
import { activateTesto, child } from './testItems';

async function until(check: () => boolean, ms = 15000): Promise<void> {
  const end = Date.now() + ms;
  while (!check()) {
    if (Date.now() > end) {
      throw new Error('timed out');
    }
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
}

/** A preset as PhpStorm writes it: the arithmetic group and its runner options, nothing else saved. */
const ARITHMETIC = `<component name="ProjectRunConfigurationManager">
  <configuration default="false" name="Arithmetic preset" type="TestoRunConfiguration">
    <TestoRunnerSettings options="-q --teamcity">
      <groups>
        <option value="arithmetic" />
      </groups>
    </TestoRunnerSettings>
    <method v="2" />
  </configuration>
</component>
`;

/** A preset with PhpStorm's runner options, which hold -n. */
const PLAIN = `<component name="ProjectRunConfigurationManager">
  <configuration default="false" name="Plain preset" type="TestoRunConfiguration">
    <method v="2" />
  </configuration>
</component>
`;

const OTHER_TYPE = `<component name="ProjectRunConfigurationManager">
  <configuration default="false" name="Tests" type="PHPUnitRunConfigurationType" />
</component>
`;

const UNMAPPED = `<component name="ProjectRunConfigurationManager">
  <configuration default="false" name="Docker preset" type="TestoRunConfiguration">
    <CommandLine>
      <PhpTestInterpreterSettings>
        <option name="interpreterName" value="PHP in Docker" />
      </PhpTestInterpreterSettings>
    </CommandLine>
    <method v="2" />
  </configuration>
</component>
`;

interface RunRecord {
  readonly profileName?: string;
  readonly presets?: Readonly<Record<string, string>>;
  readonly processes: { readonly command: readonly string[] }[];
}

describe('Testo run presets (S14.2)', () => {
  let api: TestoExtensionApi;
  const folder = vscode.workspace.workspaceFolders?.[0];
  const root = folder?.uri.fsPath ?? '';
  const presetsFolder = path.join(root, '.run');

  /** The run folder of the latest ended run. */
  function latestRunFolder(): string {
    const html = api.latestReports().find((report) => report.format === 'html');
    assert.ok(html, `the run wrote its HTML report; the Testo log ends:\n${api.discoveryLog().slice(-15).join('\n')}`);
    return path.dirname(path.dirname(html.path));
  }

  /** The record of the latest ended run. */
  function latestRecord(): RunRecord {
    return JSON.parse(fs.readFileSync(path.join(latestRunFolder(), 'run.json'), 'utf8')) as RunRecord;
  }

  /** The history row of [runFolder], as the History view gives it to its commands. */
  function row(runFolder: string): { id: string; path: string; manifest: unknown } {
    return { id: path.basename(runFolder), path: runFolder, manifest: JSON.parse(fs.readFileSync(path.join(runFolder, 'run.json'), 'utf8')) as unknown };
  }

  function groupsOf(record: RunRecord): string[] {
    return record.processes.flatMap((process) => process.command.flatMap((part, index) => (process.command[index - 1] === '--group' ? [part] : [])));
  }

  before(async function () {
    this.timeout(60000);
    api = await activateTesto();
    await api.discovered;
    await api.presetsFound;
    fs.mkdirSync(presetsFolder, { recursive: true });
    fs.writeFileSync(path.join(presetsFolder, 'Arithmetic.run.xml'), ARITHMETIC);
    fs.writeFileSync(path.join(presetsFolder, 'Other.run.xml'), OTHER_TYPE);
    fs.writeFileSync(path.join(presetsFolder, 'Broken.run.xml'), '<component><configuration');
    fs.writeFileSync(path.join(presetsFolder, 'Docker.run.xml'), UNMAPPED);
    await until(() => api.runPresets.list.length === 2);
  });

  after(async () => {
    if (folder !== undefined) {
      await api.runPresets.setActive(folder, undefined);
    }
    fs.rmSync(presetsFolder, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    await until(() => api.runPresets.list.length === 0);
  });

  // Criteria 1, 7: only the Testo presets, each a profile in every kind.
  it('offers each Testo preset as a test run profile in Run, Debug, Coverage and Mutation', () => {
    assert.deepEqual(api.runPresets.list.map((preset) => preset.relativePath).sort(), ['.run/Arithmetic.run.xml', '.run/Docker.run.xml']);
    const run = api.runPresets.find('Arithmetic preset', 'run');
    assert.ok(run);
    assert.equal(run.label, 'Arithmetic preset');
    assert.equal(run.kind, vscode.TestRunProfileKind.Run);
    assert.equal(run.isDefault, false);
    assert.equal(api.runPresets.find('Arithmetic preset', 'debug')?.kind, vscode.TestRunProfileKind.Debug);
    assert.equal(api.runPresets.find('Arithmetic preset', 'coverage')?.kind, vscode.TestRunProfileKind.Coverage);
    assert.equal(api.runPresets.find('Arithmetic preset', 'mutation')?.label, 'Arithmetic preset (Mutation)');
  });

  // Criteria 3, 7: a preset run builds the command from the preset's values and filter.
  it('runs a preset profile with its group and runner options', async function () {
    this.timeout(120000);
    const profile = api.runPresets.find('Arithmetic preset', 'run');
    assert.ok(profile);

    await profile.runHandler(new vscode.TestRunRequest(undefined, undefined, profile), new vscode.CancellationTokenSource().token);

    const record = latestRecord();
    assert.deepEqual(groupsOf(record), ['arithmetic']);
    assert.ok(!record.processes[0]?.command.includes('-n'), 'the preset runner options replace the folder ones');
    assert.equal(record.profileName, 'Arithmetic preset');
    // #646 a: the file too, so its Mutate keeps the preset under a new label and refuses it as criteria 5, 6 say.
    assert.deepEqual(record.presets, { [root]: '.run/Arithmetic.run.xml' });
  });

  // Criterion 7 (#646 d): Run All «Run with Configuration…» offers the presets beside the named profiles.
  it('offers the presets in Run with Configuration of Run All and runs the one picked', async function () {
    this.timeout(120000);
    const before = latestRunFolder();
    const window = vscode.window as { showQuickPick: unknown };
    const original = window.showQuickPick;
    let offered: string[] = [];
    window.showQuickPick = (items: readonly vscode.QuickPickItem[]) => {
      offered = items.map((item) => item.label);
      return Promise.resolve(items.find((item) => item.label === 'Arithmetic preset · Run'));
    };
    try {
      await vscode.commands.executeCommand('testo.runAll.withConfiguration');
    } finally {
      window.showQuickPick = original;
    }

    for (const label of ['Arithmetic preset · Run', 'Arithmetic preset · Debug', 'Arithmetic preset · Coverage', 'Arithmetic preset · Mutation', 'Docker preset · Run']) {
      assert.ok(offered.includes(label), `«${label}» is offered in ${JSON.stringify(offered)}`);
    }
    assert.notEqual(latestRunFolder(), before, 'the picked preset ran');
    const record = latestRecord();
    assert.equal(record.profileName, 'Arithmetic preset');
    assert.deepEqual(groupsOf(record), ['arithmetic']);
  });

  // Criterion 5: a preset whose interpreter name has no path does not start.
  it('does not start a preset run whose interpreter has no path', async function () {
    this.timeout(60000);
    const before = latestRecord();
    const profile = api.runPresets.find('Docker preset', 'run');
    assert.ok(profile);

    await profile.runHandler(new vscode.TestRunRequest(undefined, undefined, profile), new vscode.CancellationTokenSource().token);

    assert.deepEqual(latestRecord(), before);
  });

  // Criteria 11, 12, 12a: the active preset drives the built-in Run, also its Repeat; its filter only on a whole-folder run.
  it('runs the built-in profile with the active preset, its filter only when the whole folder runs', async function () {
    this.timeout(300000);
    assert.ok(folder);
    await api.runPresets.setActive(folder, '.run/Arithmetic.run.xml');
    assert.equal(api.runPresets.activeOf(folder)?.name, 'Arithmetic preset');

    await api.run(new vscode.TestRunRequest());
    const all = latestRecord();
    assert.deepEqual(groupsOf(all), ['arithmetic']);
    assert.equal(all.profileName, undefined);
    assert.deepEqual(all.presets, { [root]: '.run/Arithmetic.run.xml' });

    await api.run(new vscode.TestRunRequest([child(api.controller.items, 'tests/MathTest.php')]));
    const chosen = latestRecord();
    assert.deepEqual(groupsOf(chosen), []);
    assert.ok(!chosen.processes[0]?.command.includes('-n'), 'a run of chosen items keeps the preset values');
    const chosenRun = latestRunFolder();

    await api.runPresets.setActive(folder, undefined);
    await vscode.commands.executeCommand('testo.history.repeat', row(chosenRun));
    assert.notEqual(latestRunFolder(), chosenRun);
    const repeated = latestRecord();
    assert.deepEqual(groupsOf(repeated), [], 'a repeat of chosen items leaves the preset filter out');
    assert.ok(!repeated.processes[0]?.command.includes('-n'), 'a repeat keeps the values of the preset the run recorded');
    assert.deepEqual(repeated.presets, { [root]: '.run/Arithmetic.run.xml' });

    fs.writeFileSync(path.join(presetsFolder, 'Plain.run.xml'), PLAIN);
    try {
      await until(() => api.runPresets.list.length === 3);
      await api.runPresets.setActive(folder, '.run/Plain.run.xml');
      const before = latestRunFolder();
      await vscode.commands.executeCommand('testo.history.repeat', row(chosenRun));
      assert.notEqual(latestRunFolder(), before);
      const underOther = latestRecord();
      assert.ok(!underOther.processes[0]?.command.includes('-n'), 'a repeat keeps the recorded preset while another one is active');
      assert.deepEqual(underOther.presets, { [root]: '.run/Arithmetic.run.xml' });
    } finally {
      await api.runPresets.setActive(folder, undefined);
      fs.rmSync(path.join(presetsFolder, 'Plain.run.xml'), { force: true });
      await until(() => api.runPresets.list.length === 2);
    }

    await api.run(new vscode.TestRunRequest());
    const plain = latestRecord();
    assert.deepEqual(groupsOf(plain), []);
    assert.equal(plain.profileName, undefined);
    assert.equal(plain.presets, undefined);
  });

  // Criterion 11: «Default» becomes active once the active preset's file is gone.
  it('falls back to Default when the active preset file is deleted', async function () {
    this.timeout(30000);
    assert.ok(folder);
    await api.runPresets.setActive(folder, '.run/Docker.run.xml');
    fs.rmSync(path.join(presetsFolder, 'Docker.run.xml'));

    await until(() => api.runPresets.list.length === 1);

    assert.equal(api.runPresets.activeOf(folder), undefined);
  });
});
