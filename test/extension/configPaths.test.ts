import * as assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as vscode from 'vscode';
import { activateTesto } from './testItems';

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

const fromTesto = (diagnostics: readonly vscode.Diagnostic[]): vscode.Diagnostic[] => diagnostics.filter((each) => each.source === 'Testo');

// Spec S19 criteria 5–7 on a config file in a fresh folder of the workspace fixture: `tests` resolves against the run
// directory, the fixture's root, where it exists; `__DIR__ . '/gone'` against the new folder, where the test makes it.
describe('paths in a Testo config (spec S19, criteria 5-7)', () => {
  let folder: string;
  let file: vscode.Uri;

  before(async () => {
    await activateTesto();
    const workspace = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;
    assert.ok(workspace !== undefined);
    folder = fs.mkdtempSync(path.join(workspace, 'config-paths-'));
    const config = path.join(folder, 'finder.php');
    fs.writeFileSync(config, "<?php\nreturn new \\Testo\\Application\\Config\\FinderConfig(\n    include: ['tests', __DIR__ . '/gone'],\n);\n");
    file = vscode.Uri.file(config);
  });

  after(async () => {
    await vscode.commands.executeCommand('workbench.action.closeAllEditors');
    await fs.promises.rm(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }).catch(() => undefined);
  });

  it('links an existing folder to the Explorer (criterion 5)', async () => {
    await vscode.window.showTextDocument(file);
    const links = await vscode.commands.executeCommand<vscode.DocumentLink[]>('vscode.executeLinkProvider', file);
    assert.equal(links.length, 1);
    const [link] = links;
    assert.deepEqual([link?.range.start.line, link?.range.start.character, link?.range.end.character], [2, 15, 20]);
    const target = link?.target;
    assert.equal(target?.scheme, 'command');
    assert.equal(target.path, 'revealInExplorer');
    const [argument] = JSON.parse(decodeURIComponent(target.query)) as [{ readonly path: string }];
    const workspace = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath ?? '';
    assert.equal(vscode.Uri.from({ scheme: 'file', path: argument.path }).fsPath.toLowerCase(), path.join(workspace, 'tests').toLowerCase());
  });

  it('warns on a missing path in Testo\'s words, and drops the warning once the path is there (criterion 7)', async () => {
    await vscode.window.showTextDocument(file);
    const gone = path.join(folder, 'gone');
    const shown = fromTesto(await diagnosticsUntil(file, (each) => fromTesto(each).length > 0));
    assert.deepEqual(shown.map((each) => [each.message.toLowerCase(), each.range.start.line, each.severity]), [
      [`file or directory not found: ${gone}`.toLowerCase(), 2, vscode.DiagnosticSeverity.Warning],
    ]);
    fs.mkdirSync(gone);
    assert.deepEqual(fromTesto(await diagnosticsUntil(file, (each) => fromTesto(each).length === 0)), []);
  });

  // #752: entries resolve against the run directory, so a change of testo.cwd checks them again without an edit.
  it('warns again when testo.cwd moves the run directory, and clears when it moves back', async () => {
    await vscode.window.showTextDocument(file);
    const onTests = (diagnostics: readonly vscode.Diagnostic[]): vscode.Diagnostic[] => fromTesto(diagnostics).filter((each) => each.range.start.character === 15);
    const testo = vscode.workspace.getConfiguration('testo');
    try {
      await testo.update('cwd', path.basename(folder), vscode.ConfigurationTarget.Global);
      const shown = onTests(await diagnosticsUntil(file, (each) => onTests(each).length > 0));
      assert.deepEqual(shown.map((each) => each.message.toLowerCase()), [`file or directory not found: ${path.join(folder, 'tests')}`.toLowerCase()]);
    } finally {
      await testo.update('cwd', undefined, vscode.ConfigurationTarget.Global);
    }
    assert.deepEqual(onTests(await diagnosticsUntil(file, (each) => onTests(each).length === 0)), []);
  });

  it('offers the folders and files of the run directory inside the string (criterion 6)', async () => {
    await vscode.window.showTextDocument(file);
    const items = await vscode.commands.executeCommand<vscode.CompletionList>('vscode.executeCompletionItemProvider', file, new vscode.Position(2, 17));
    const offered = items.items.filter((item) => item.kind === vscode.CompletionItemKind.Folder || item.kind === vscode.CompletionItemKind.File);
    const tests = offered.find((item) => item.label === 'tests');
    assert.equal(tests?.kind, vscode.CompletionItemKind.Folder);
    assert.ok(tests.range instanceof vscode.Range);
    assert.deepEqual([tests.range.start.character, tests.range.end.character], [15, 20]);
    assert.ok(!offered.some((item) => item.label === 'composer.json'), 'only names that start with «te»');
  });
});
