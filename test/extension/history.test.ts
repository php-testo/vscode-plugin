import * as assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as vscode from 'vscode';
import type { TestoExports, TestoExtensionApi } from '../../src/extension';
import { child } from './testItems';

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

describe('Testo history (S7.2)', () => {
  let api: TestoExtensionApi;

  before(async () => {
    const php = process.env['TESTO_PHP'];
    if (php !== undefined && php !== '') {
      await vscode.workspace.getConfiguration('testo').update('php', php, vscode.ConfigurationTarget.Global);
    }
    const extension = vscode.extensions.getExtension<TestoExports>('testo.testo-vscode');
    assert.ok(extension, 'the extension is installed');
    api = await (await extension.activate()).api;
    await api.discovered;
  });

  // Criterion 19: the commands of the view, its rows and the panel title.
  it('registers the history commands', async () => {
    const commands = new Set(await vscode.commands.getCommands(true));
    for (const id of ['replay', 'repeat', 'keep', 'discard', 'lock', 'clear']) {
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

  // Criterion 14: while a run goes on, a replay is refused and the run keeps the panel to itself.
  it('refuses a replay while a run is in progress', async function () {
    this.timeout(180000);
    await api.run(new vscode.TestRunRequest());
    const earlier = latestRunFolder(api);
    assert.ok(api.panelState().verdict !== undefined);

    const running = api.run(new vscode.TestRunRequest([child(api.controller.items, 'tests/MathTest.php')]));
    for (let waited = 0; api.panelState().verdict !== undefined; waited += 10) {
      assert.ok(waited < 60000, 'the run started');
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    await vscode.commands.executeCommand('testo.history.replay', row(earlier));
    await running;
    const live = api.panelState();

    await vscode.commands.executeCommand('testo.history.replay', row(latestRunFolder(api)));
    assert.deepEqual({ ...live, time: undefined }, { ...api.panelState(), time: undefined });
  });
});
