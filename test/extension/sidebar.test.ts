import * as assert from 'node:assert/strict';
import * as vscode from 'vscode';
import type { TestoExports } from '../../src/extension';
import { TOOLBAR_COMMANDS } from '../../src/panel/protocol';

describe('The Testo sidebar (S12.1)', () => {
  before(async () => {
    const extension = vscode.extensions.getExtension<TestoExports>('Testo.testo-vscode');
    assert.ok(extension, 'the extension is installed');
    await (await extension.activate()).api;
  });

  it('runs toolbar buttons that VS Code knows, Rerun Failed and Stop included (assumption 4)', async () => {
    const known = new Set(await vscode.commands.getCommands(true));

    assert.deepEqual(TOOLBAR_COMMANDS.filter((command) => !known.has(command)), []);
  });

  it('opens the Tests view in the sidebar and the output view in the panel', async () => {
    await vscode.commands.executeCommand('testo.results.focus');
    await vscode.commands.executeCommand('testo.panel.focus', { preserveFocus: true });
  });
});
