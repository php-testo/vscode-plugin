import * as assert from 'node:assert/strict';
import * as path from 'node:path';
import * as vscode from 'vscode';
import type { TestoExtensionApi } from '../../src/extension';
import { activateTesto, child } from './testItems';

async function until(check: () => boolean, ms = 10000): Promise<void> {
  const end = Date.now() + ms;
  while (!check()) {
    if (Date.now() > end) {
      throw new Error('timed out');
    }
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
}

describe('A run shows the Testo views (S22.1)', () => {
  let api: TestoExtensionApi;

  before(async () => {
    api = await activateTesto();
  });

  // Criteria 1, 2: the Explorer in the sidebar and the panel closed; a live run brings up the Tests view and «Testo Channels».
  it('shows the Tests view and the Testo Channels view when a live run starts', async function () {
    this.timeout(120000);
    const folder = vscode.workspace.workspaceFolders?.[0];
    assert.ok(folder !== undefined);
    await vscode.window.showTextDocument(vscode.Uri.file(path.join(folder.uri.fsPath, 'tests', 'GreeterTest.php')));
    await vscode.commands.executeCommand('workbench.view.explorer');
    await vscode.commands.executeCommand('workbench.action.closePanel');
    await until(() => !api.runViewsVisible().tests && !api.runViewsVisible().output);

    await api.run(new vscode.TestRunRequest([child(api.controller.items, 'tests/GreeterTest.php')]));

    await until(() => api.runViewsVisible().tests && api.runViewsVisible().output);
  });
});
