import * as assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as vscode from 'vscode';
import type { TestoExtensionApi } from '../../src/extension';
import { TOOLBAR_COMMANDS } from '../../src/panel/protocol';
import { activateTesto, child, testPhp } from './testItems';

/** The arguments of the latest run's first Testo process without its report options, whose paths name the run. */
function latestCommand(api: TestoExtensionApi): string[] {
  const html = api.latestReports().find((report) => report.format === 'html');
  assert.ok(html !== undefined, 'the run wrote its HTML report');
  const record = JSON.parse(fs.readFileSync(path.join(path.dirname(path.dirname(html.path)), 'run.json'), 'utf8')) as {
    processes: { command: string[] }[];
  };
  return (record.processes[0]?.command ?? []).filter((part) => !part.startsWith('--log-'));
}

/** The profile and the Testo arguments of the latest run, as its `run.json` records them. */
function latestRun(api: TestoExtensionApi): { profile: string; command: string[] } {
  const html = api.latestReports().find((report) => report.format === 'html');
  assert.ok(html !== undefined, 'the run wrote its HTML report');
  const record = JSON.parse(fs.readFileSync(path.join(path.dirname(path.dirname(html.path)), 'run.json'), 'utf8')) as { profile: string };
  return { profile: record.profile, command: latestCommand(api) };
}

/** Whether the PHP of the tests has Xdebug: without it, a Coverage run refuses and starts no Testo process (CI). */
function xdebugLoaded(): boolean {
  return /^xdebug$/im.test(spawnSync(testPhp(), ['-m'], { encoding: 'utf8' }).stdout);
}

/** Whether the latest run wrote no HTML report: a Coverage run without Xdebug started no Testo process. */
function wroteNoReport(api: TestoExtensionApi): boolean {
  return !api.latestReports().some((report) => report.format === 'html');
}

/** The `--path` and `--filter` pairs of [command]: the tests a run selects, whatever its kind adds. */
function selection(command: readonly string[]): string[] {
  return command.flatMap((part, index) => (part === '--path' || part === '--filter' ? [part, command[index + 1] ?? ''] : []));
}

/** The context VS Code hands a node menu command of the Tests view: the row's `data-vscode-context` and the view id. */
function rowContext(nodeId: string): Record<string, unknown> {
  return { webview: 'testo.results', webviewSection: 'node', nodeId, preventDefaultContextMenuItems: true };
}

describe('The Testo sidebar (S12.1, S12.2)', () => {
  let api: TestoExtensionApi;

  before(async () => {
    api = await activateTesto();
  });

  it('runs toolbar buttons that VS Code knows, Rerun Failed and Stop included (assumption 4)', async () => {
    const known = new Set(await vscode.commands.getCommands(true));

    assert.deepEqual(TOOLBAR_COMMANDS.filter((command) => !known.has(command)), []);
  });

  it('opens the Tests view in the sidebar and the output view in the panel', async () => {
    await vscode.commands.executeCommand('testo.results.focus');
    await vscode.commands.executeCommand('testo.panel.focus', { preserveFocus: true });
  });

  // S12 criterion 12: Run on a data set node runs that one item, with the command line of a Test Explorer run of it.
  it('runs the data set a node shows, as the Test Explorer runs its item', async function () {
    this.timeout(120000);
    await api.run(new vscode.TestRunRequest());
    const dataSet = Object.values(api.panelState().nodes).find((node) => node.name === 'Dataset #1 [two]');
    assert.ok(dataSet !== undefined);
    const doubles = child(child(child(api.controller.items, 'tests/DataProviderTest.php').children, 'DataProviderTest').children, 'doubles');
    await api.run(new vscode.TestRunRequest([child(doubles.children, 'Dataset #1 [two]')]));
    const explorer = latestCommand(api);
    const shown = Object.values(api.panelState().nodes).find((node) => node.name === 'Dataset #1 [two]');
    assert.ok(shown !== undefined);

    await vscode.commands.executeCommand('testo.results.run', rowContext(shown.id));

    assert.deepEqual(latestCommand(api), explorer);
    // The selector of that data set, as a Test Explorer run of it passed it to Testo in the fixture workspace.
    assert.equal(explorer[explorer.indexOf('--filter') + 1], 'Fixture\\Tests\\DataProviderTest::doubles:0:1', explorer.join(' '));
  });

  // S12 criterion 14: the root maps to no item, so a run command on it starts nothing.
  it('starts no run for the root', async () => {
    let started = 0;
    const listener = api.onDidStartRun(() => {
      started++;
    });
    try {
      await vscode.commands.executeCommand('testo.results.run', rowContext('root'));
    } finally {
      listener.dispose();
    }
    assert.equal(started, 0);
  });

  // S12 criterion 15: Jump to Source opens the node as a double-click in the tree does.
  it('opens the file of a node on Jump to Source', async () => {
    await vscode.commands.executeCommand('workbench.action.closeAllEditors');
    const test = Object.values(api.panelState().nodes).find((node) => node.name === 'Dataset #1 [two]');
    assert.ok(test !== undefined);

    await vscode.commands.executeCommand('testo.results.jumpToSource', rowContext(test.id));

    const file = path.join(vscode.workspace.workspaceFolders?.[0]?.uri.fsPath ?? '', 'tests', 'DataProviderTest.php');
    const deadline = Date.now() + 10000;
    while (vscode.window.activeTextEditor?.document.uri.fsPath.toLowerCase() !== file.toLowerCase() && Date.now() < deadline) {
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    assert.equal(vscode.window.activeTextEditor?.document.uri.fsPath.toLowerCase(), file.toLowerCase());
  });
});

describe('Run All and Rerun in every mode (S13.2)', () => {
  let api: TestoExtensionApi;

  before(async () => {
    api = await activateTesto();
  });

  // S13 criterion 6: an entry of the Run All menu runs every test with the built-in profile of its kind.
  it('runs every test with the built-in profile of the picked kind', async function () {
    this.timeout(180000);
    await api.run(new vscode.TestRunRequest());
    const all = latestRun(api);
    assert.equal(all.profile, 'run');

    await vscode.commands.executeCommand('testo.runAll.run');
    assert.deepEqual(latestRun(api), all);

    await vscode.commands.executeCommand('testo.runAll.coverage');
    if (!xdebugLoaded()) {
      assert.ok(wroteNoReport(api), 'the Coverage run refused without Xdebug');
      return;
    }
    const coverage = latestRun(api);
    assert.equal(coverage.profile, 'coverage');
    assert.deepEqual(selection(coverage.command), selection(all.command));
  });

  // S13 criterion 8: Rerun in a kind rebuilds the shown run's request and runs it with the built-in profile of that kind.
  it('reruns the shown run in another kind with the same tests', async function () {
    this.timeout(180000);
    await api.run(new vscode.TestRunRequest([child(api.controller.items, 'tests/MathTest.php')]));
    const shown = latestRun(api);
    assert.notDeepEqual(selection(shown.command), [], shown.command.join(' '));

    // The menu entry «Rerun» runs the shown run as a Run, with the same tests.
    await vscode.commands.executeCommand('testo.rerun.run');
    assert.deepEqual(latestRun(api), shown);

    await vscode.commands.executeCommand('testo.rerun.coverage');
    if (!xdebugLoaded()) {
      assert.ok(wroteNoReport(api), 'the Coverage run refused without Xdebug');
      return;
    }
    const coverage = latestRun(api);
    assert.equal(coverage.profile, 'coverage');
    assert.deepEqual(selection(coverage.command), selection(shown.command));

    // The main part of Rerun repeats the shown run in its recorded kind; the entry «Rerun» runs it as a Run.
    await vscode.commands.executeCommand('testo.history.repeat');
    const again = latestRun(api);
    assert.equal(again.profile, 'coverage');
    assert.deepEqual(selection(again.command), selection(shown.command));

    await vscode.commands.executeCommand('testo.rerun.run');
    assert.deepEqual(latestRun(api), shown);
  });
});
