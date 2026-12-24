import * as assert from 'node:assert/strict';
import * as path from 'node:path';
import * as vscode from 'vscode';
import { activateTesto } from './testItems';

function fixture(file: string): vscode.Uri {
  const folder = vscode.workspace.workspaceFolders?.[0];
  assert.ok(folder, 'the fixture workspace is open');
  return vscode.Uri.file(path.join(folder.uri.fsPath, file));
}

/** The diagnostics of [uri] once [done] holds for them, or the last ones after 10 s. */
async function diagnosticsUntil(uri: vscode.Uri, done: (diagnostics: vscode.Diagnostic[]) => boolean): Promise<vscode.Diagnostic[]> {
  const deadline = Date.now() + 10000;
  let diagnostics = vscode.languages.getDiagnostics(uri);
  while (!done(diagnostics) && Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 50));
    diagnostics = vscode.languages.getDiagnostics(uri);
  }
  return diagnostics;
}

describe('Testo editor helpers (spec S8)', () => {
  before(async () => {
    await activateTesto();
  });

  it('opens a file named testo as PHP and leaves testo.bat a batch file (criterion 1)', async () => {
    assert.equal((await vscode.workspace.openTextDocument(fixture('testo'))).languageId, 'php');
    assert.equal((await vscode.workspace.openTextDocument(fixture('testo.bat'))).languageId, 'bat');
  });

  describe('#[Group] diagnostics (criteria 10-13)', () => {
    const source = "<?php\nfinal class OrderTest {\n    #[\\Testo\\Filter\\Group('!slow')]\n    public function testOrder(): void {}\n}\n";

    afterEach(async () => {
      await vscode.workspace.getConfiguration('testo').update('diagnostics.groupNames', undefined, vscode.ConfigurationTarget.Global);
      await vscode.commands.executeCommand('workbench.action.closeAllEditors');
    });

    it('warns with source Testo and the inspection code, and drops the warning when the setting turns false', async () => {
      const document = await vscode.workspace.openTextDocument({ language: 'php', content: source });
      const [warning] = await diagnosticsUntil(document.uri, (diagnostics) => diagnostics.length > 0);
      assert.ok(warning, 'the group name gets a warning');
      assert.equal(warning.source, 'Testo');
      assert.equal(warning.code, 'TestoGroupNameInspection');
      assert.equal(warning.severity, vscode.DiagnosticSeverity.Warning);
      assert.equal(document.getText(warning.range), "'!slow'");
      await vscode.workspace.getConfiguration('testo').update('diagnostics.groupNames', false, vscode.ConfigurationTarget.Global);
      assert.deepEqual(await diagnosticsUntil(document.uri, (diagnostics) => diagnostics.length === 0), []);
    });

    it('drops the warnings of a document when it closes', async () => {
      const document = await vscode.workspace.openTextDocument({ language: 'php', content: source });
      await vscode.window.showTextDocument(document);
      assert.equal((await diagnosticsUntil(document.uri, (diagnostics) => diagnostics.length > 0)).length, 1);
      await vscode.commands.executeCommand('workbench.action.revertAndCloseActiveEditor');
      assert.deepEqual(await diagnosticsUntil(document.uri, (diagnostics) => diagnostics.length === 0), []);
    });
  });
});
