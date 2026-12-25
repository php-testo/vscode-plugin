import * as assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import * as vscode from 'vscode';
import type { TestoExports, TestoExtensionApi } from '../../src/extension';
import { child, useTestPhp } from './testItems';

/** The folder of the latest run, found from its HTML report in `p0/`. */
function latestRunFolder(api: TestoExtensionApi): string {
  const html = api.latestReports().find((report) => report.format === 'html');
  assert.ok(html !== undefined);
  return path.dirname(path.dirname(html.path));
}

/** A history row of the run in [folder], as the view hands it to a command. */
function row(folder: string): { id: string; path: string; manifest: unknown } {
  return { id: path.basename(folder), path: folder, manifest: JSON.parse(fs.readFileSync(path.join(folder, 'run.json'), 'utf8')) as unknown };
}

describe('Testo history (S7.2-S7.4)', () => {
  let api: TestoExtensionApi;

  before(async () => {
    await useTestPhp();
    const extension = vscode.extensions.getExtension<TestoExports>('Testo.testo-vscode');
    assert.ok(extension, 'the extension is installed');
    api = await (await extension.activate()).api;
    await api.discovered;
  });

  // Criterion 19: the commands of the view, its rows and the panel title.
  it('registers the history commands', async () => {
    const commands = new Set(await vscode.commands.getCommands(true));
    for (const id of ['replay', 'repeat', 'keep', 'discard', 'lock', 'clear', 'export', 'import', 'reveal']) {
      assert.ok(commands.has(`testo.history.${id}`), id);
    }
  });

  // Criteria 13, 8, 17: a replay shows what the live run showed; Lock is recorded; Repeat starts a new run.
  it('replays a run as it was, locks it, and repeats it', async function () {
    this.timeout(180000);
    await api.run(new vscode.TestRunRequest());
    const live = api.panelState();
    const folder = latestRunFolder(api);

    await vscode.commands.executeCommand('testo.history.replay', row(folder));
    // The recorder reads the clock a moment after the panel does, so the total time may differ by a few milliseconds;
    // equal timings for one clock are proven in test/unit/runReplay.test.ts.
    assert.deepEqual({ ...api.panelState(), time: undefined }, { ...live, time: undefined });

    await vscode.commands.executeCommand('testo.history.lock', row(folder));
    assert.equal((row(folder).manifest as { retention: string }).retention, 'locked');

    await vscode.commands.executeCommand('testo.history.repeat', row(folder));
    assert.notEqual(latestRunFolder(api), folder);
  });

  // S11 criterion 24: a run of a named profile records its name; Repeat Run runs that profile again, or the built-in
  // profile of the same kind once the name is gone.
  it('records the named profile of a run and repeats with it', async function () {
    this.timeout(180000);
    const configuration = vscode.workspace.getConfiguration('testo');
    const settingsFolder = path.join(vscode.workspace.workspaceFolders?.[0]?.uri.fsPath ?? '', '.vscode');
    const settingsFolderExisted = fs.existsSync(settingsFolder);
    const profileName = (folder: string): unknown => (row(folder).manifest as { profileName?: unknown }).profileName;
    await configuration.update('profiles', [{ name: 'Arithmetic', kinds: ['run'], groups: ['arithmetic'] }], vscode.ConfigurationTarget.Workspace);
    try {
      const deadline = Date.now() + 10000;
      while (api.namedProfiles.find('Arithmetic', 'run') === undefined && Date.now() < deadline) {
        await new Promise((resolve) => setTimeout(resolve, 50));
      }
      const named = api.namedProfiles.find('Arithmetic', 'run');
      assert.ok(named, 'the named profile is registered');
      const source = new vscode.CancellationTokenSource();
      await named.runHandler(new vscode.TestRunRequest(undefined, undefined, named), source.token);
      source.dispose();
      const first = latestRunFolder(api);
      assert.equal(profileName(first), 'Arithmetic');

      await vscode.commands.executeCommand('testo.history.repeat', row(first));
      const repeated = latestRunFolder(api);
      assert.notEqual(repeated, first);
      assert.equal(profileName(repeated), 'Arithmetic');

      await configuration.update('profiles', undefined, vscode.ConfigurationTarget.Workspace);
      while (api.namedProfiles.find('Arithmetic', 'run') !== undefined && Date.now() < deadline + 10000) {
        await new Promise((resolve) => setTimeout(resolve, 50));
      }
      await vscode.commands.executeCommand('testo.history.repeat', row(first));
      const builtIn = latestRunFolder(api);
      assert.notEqual(builtIn, repeated);
      assert.equal(profileName(builtIn), undefined);
    } finally {
      await configuration.update('profiles', undefined, vscode.ConfigurationTarget.Workspace);
      if (!settingsFolderExisted) {
        fs.rmSync(settingsFolder, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
      }
    }
  });

  // Criterion 14: while a run goes on, a replay is refused and the run keeps the panel to itself.
  it('refuses a replay while a run is in progress', async function () {
    this.timeout(180000);
    await api.run(new vscode.TestRunRequest());
    const earlier = latestRunFolder(api);
    assert.ok(api.panelState().verdict !== undefined);

    const started = new Promise<void>((resolve) => {
      const subscription = api.onDidStartRun(() => {
        subscription.dispose();
        resolve();
      });
    });
    const running = api.run(new vscode.TestRunRequest([child(api.controller.items, 'tests/MathTest.php')]));
    await started;
    // False tells the «Show history» pick list to select nothing in the live run (S7 #544 point 4).
    assert.equal(await vscode.commands.executeCommand('testo.history.replay', row(earlier)), false);
    await running;
    const live = api.panelState();

    assert.equal(await vscode.commands.executeCommand('testo.history.replay', row(latestRunFolder(api))), true);
    assert.deepEqual({ ...live, time: undefined }, { ...api.panelState(), time: undefined });
  });

  // Criteria 20, 21: an exported run comes back as a locked copy next to the original.
  it('exports a run and imports it back', async function () {
    this.timeout(180000);
    await api.run(new vscode.TestRunRequest());
    const folder = latestRunFolder(api);
    const zip = vscode.Uri.file(path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'testo-export-')), 'run.zip'));

    await vscode.commands.executeCommand('testo.history.export', row(folder), zip);
    assert.ok(fs.existsSync(zip.fsPath), 'the zip is written');

    await vscode.commands.executeCommand('testo.history.import', zip);
    const copy = `${folder}-2`;
    assert.equal((row(copy).manifest as { retention: string }).retention, 'locked');
    assert.equal(fs.readFileSync(path.join(copy, 'output.log'), 'utf8'), fs.readFileSync(path.join(folder, 'output.log'), 'utf8'));
  });

  // Criterion 23: Reveal hands the run folder to revealFileInOS.
  it('reveals a run folder in the file explorer', async () => {
    const folder = latestRunFolder(api);
    const calls: unknown[][] = [];
    const original = vscode.commands.executeCommand;
    const commands = vscode.commands as { executeCommand: typeof original };
    commands.executeCommand = (<T>(command: string, ...rest: unknown[]): Thenable<T> => {
      calls.push([command, ...rest]);
      return command === 'revealFileInOS' ? Promise.resolve(undefined as T) : original<T>(command, ...rest);
    }) as typeof original;
    try {
      await vscode.commands.executeCommand('testo.history.reveal', row(folder));
    } finally {
      commands.executeCommand = original;
    }
    const reveal = calls.find(([command]) => command === 'revealFileInOS');
    assert.ok(reveal !== undefined, 'revealFileInOS was called');
    assert.equal((reveal[1] as vscode.Uri).fsPath, vscode.Uri.file(folder).fsPath);
  });

  // Criterion 24: after a run, «Show history» sits above the test method (MathTest.php line 15), not above its class.
  it('shows «Show history» above a test an archived run holds, never above its class', async function () {
    this.timeout(180000);
    await api.run(new vscode.TestRunRequest());
    const folder = vscode.workspace.workspaceFolders?.[0];
    assert.ok(folder !== undefined);
    const uri = vscode.Uri.joinPath(folder.uri, 'tests', 'MathTest.php');
    await vscode.workspace.openTextDocument(uri);

    const lenses = (await vscode.commands.executeCommand<vscode.CodeLens[] | undefined>('vscode.executeCodeLensProvider', uri)) ?? [];
    const history = lenses.filter((lens) => lens.command?.title === 'Show history');

    assert.deepEqual(history.map((lens) => lens.range.start.line), [14]);
    assert.deepEqual(history[0]?.command?.arguments, [['workspace/tests/MathTest.php::\\Fixture\\Tests\\MathTest::sumsTwoNumbers']]);

    // S13 criterion 2: testo.codeLens.history false hides it.
    const testo = vscode.workspace.getConfiguration('testo');
    await testo.update('codeLens.history', false, vscode.ConfigurationTarget.Workspace);
    try {
      const hidden = (await vscode.commands.executeCommand<vscode.CodeLens[] | undefined>('vscode.executeCodeLensProvider', uri)) ?? [];
      assert.deepEqual(hidden.filter((lens) => lens.command?.title === 'Show history'), []);
    } finally {
      await testo.update('codeLens.history', undefined, vscode.ConfigurationTarget.Workspace);
    }
  });
});
