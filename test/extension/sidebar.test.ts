import * as assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as vscode from 'vscode';
import type { TestoExtensionApi } from '../../src/extension';
import { TOOLBAR_COMMANDS } from '../../src/panel/protocol';
import { activateTesto, child } from './testItems';

/** The arguments of the latest run's first Testo process without its report options, whose paths name the run. */
function latestCommand(api: TestoExtensionApi): string[] {
  const html = api.latestReports().find((report) => report.format === 'html');
  assert.ok(html !== undefined, 'the run wrote its HTML report');
  const record = JSON.parse(fs.readFileSync(path.join(path.dirname(path.dirname(html.path)), 'run.json'), 'utf8')) as {
    processes: { command: string[] }[];
  };
  return (record.processes[0]?.command ?? []).filter((part) => !part.startsWith('--log-'));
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
