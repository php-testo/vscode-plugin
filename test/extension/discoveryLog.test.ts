import * as assert from 'node:assert/strict';
import * as vscode from 'vscode';
import type { TestoExports } from '../../src/extension';
import { normalizePath } from '../../src/testo/locationHint';

describe('the Testo output channel', () => {
  it('logs the config file, the suite locations and the tests of each file discovery read', async () => {
    const extension = vscode.extensions.getExtension<TestoExports>('testo.testo-vscode');
    assert.ok(extension, 'the extension is installed');
    const api = await (await extension.activate()).api;
    await api.discovered;
    const folder = vscode.workspace.workspaceFolders?.[0];
    assert.ok(folder, 'the fixture workspace is open');
    const root = normalizePath(folder.uri.fsPath);
    const lines = api.discoveryLog();

    assert.ok(lines.includes(`Folder ${root}, run directory ${root}`), lines.join('\n'));
    assert.ok(lines.includes(`Config file ${root}/testo.php`), lines.join('\n'));
    assert.ok(lines.includes(`Suite 1: ${root}/tests`), lines.join('\n'));
    assert.ok(lines.includes(`Suite 2: ${root}/src`), lines.join('\n'));
    assert.ok(
      lines.some((line) => line.startsWith(`${root}/tests/DataProviderTest.php: `) && line.includes('\\DataProviderTest::doubles')),
      lines.join('\n'),
    );
  });
});
