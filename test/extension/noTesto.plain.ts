import * as assert from 'node:assert';
import * as vscode from 'vscode';
import type { TestoExports } from '../../src/extension';

// Runs in test/fixtures/plain-php, a PHP project without Testo (the «plain» run of .vscode-test.mjs).
describe('Testo in a PHP project without Testo', () => {
  it('builds no Testo UI, then starts once a testo.php appears', async function () {
    this.timeout(60000);
    const extension = vscode.extensions.getExtension<TestoExports>('testo.testo-vscode');
    assert.ok(extension, 'the extension is installed');
    const exports = await extension.activate();
    assert.equal(exports.enabled(), false);
    assert.ok(!(await vscode.commands.getCommands(true)).includes('testo.refresh'), 'no Testo command is registered');

    const [folder] = vscode.workspace.workspaceFolders ?? [];
    assert.ok(folder);
    const config = vscode.Uri.joinPath(folder.uri, 'testo.php');
    await vscode.workspace.fs.writeFile(config, new TextEncoder().encode('<?php\n\nreturn [];\n'));
    try {
      const api = await Promise.race([
        exports.api,
        new Promise<never>((_, reject) => {
          setTimeout(() => {
            reject(new Error('Testo did not start within 30 s'));
          }, 30000);
        }),
      ]);
      assert.equal(exports.enabled(), true);
      assert.ok(api.controller, 'the test controller is built');
      assert.ok((await vscode.commands.getCommands(true)).includes('testo.refresh'), 'the Testo commands are registered');
    } finally {
      await vscode.workspace.fs.delete(config);
    }
  });
});
