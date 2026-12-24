import * as assert from 'node:assert/strict';
import * as fs from 'node:fs';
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
    assert.equal((await vscode.workspace.openTextDocument(fixture('scripts/testo'))).languageId, 'php');
    assert.equal((await vscode.workspace.openTextDocument(fixture('scripts/testo.bat'))).languageId, 'bat');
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

  describe('completion and Generate Testo Test Method (criteria 2-5, 9)', () => {
    const source = '<?php\nnamespace App;\n\nfinal class CalcTest\n{\n    #[\\Testo\\Test]\n    public function adds(): void {}\n\n}\n';

    afterEach(async () => {
      await vscode.commands.executeCommand('workbench.action.closeAllEditors');
    });

    it('offers test, data and bench in a Testo class body, with the use of Testo\\Test', async () => {
      const document = await vscode.workspace.openTextDocument({ language: 'php', content: source });
      const caret = document.positionAt(source.indexOf('{}\n\n}') + 3);
      const list = await vscode.commands.executeCommand<vscode.CompletionList>('vscode.executeCompletionItemProvider', document.uri, caret);
      const testo = list.items.filter((item) => typeof item.label !== 'string' && item.label.description?.startsWith('Testo: '));
      const labels = testo.map((item) => (typeof item.label === 'string' ? item.label : item.label.label));
      assert.deepEqual([...labels].sort(), ['bench', 'data', 'test']);
      assert.equal(testo.find((item) => typeof item.label !== 'string' && item.label.label === 'test')?.additionalTextEdits?.[0]?.newText, '\n\nuse Testo\\Test;');
    });

    it('offers the source action in a Testo class and inserts the method after the one at the caret', async () => {
      const document = await vscode.workspace.openTextDocument({ language: 'php', content: source });
      await vscode.window.showTextDocument(document);
      const caret = document.positionAt(source.indexOf('{}\n\n}') + 2);
      const actions = await vscode.commands.executeCommand<vscode.CodeAction[]>(
        'vscode.executeCodeActionProvider', document.uri, new vscode.Range(caret, caret), 'source.testo.generateTestMethod',
      );
      const action = actions.find((each) => each.title === 'Generate Testo Test Method');
      assert.ok(action?.edit, 'the action is offered');
      assert.equal(action.kind?.value, 'source.testo.generateTestMethod');
      assert.ok(await vscode.workspace.applyEdit(action.edit));
      const text = document.getText();
      assert.ok(text.includes('use Testo\\Test;'), text);
      assert.ok(text.includes('public function adds(): void {}\n\n    #[Test]\n    public function testName(): void\n    {\n    }'), text);
    });

    it('offers no source action in a class that is not a Testo class', async () => {
      const plain = '<?php\nfinal class Calculator\n{\n    public function add() {}\n}\n';
      const document = await vscode.workspace.openTextDocument({ language: 'php', content: plain });
      const caret = document.positionAt(plain.indexOf('{}') + 2);
      const actions = await vscode.commands.executeCommand<vscode.CodeAction[]>(
        'vscode.executeCodeActionProvider', document.uri, new vscode.Range(caret, caret), 'source.testo.generateTestMethod',
      );
      assert.deepEqual(actions.map((each) => each.title), []);
    });
  });

  describe('New Test and New Test for Class (criteria 6-8)', () => {
    const created = ['tests/ScratchTest.php', 'tests/Gen/CalcTest.php', 'src/Gen/Calc.php'];

    after(async () => {
      await vscode.commands.executeCommand('workbench.action.closeAllEditors');
      for (const file of created) {
        fs.rmSync(fixture(file).fsPath, { force: true, maxRetries: 10, retryDelay: 100 });
      }
      fs.rmSync(fixture('tests/Gen').fsPath, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
      fs.rmSync(fixture('src/Gen').fsPath, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    });

    it('creates the test with the namespace of its folder, opens it, and refuses an existing file', async () => {
      const file = await vscode.commands.executeCommand<vscode.Uri | undefined>('testo.newTest', fixture('tests'), { name: 'Scratch' });
      assert.equal(file?.fsPath, fixture('tests/ScratchTest.php').fsPath);
      assert.equal(fs.readFileSync(fixture('tests/ScratchTest.php').fsPath, 'utf8'), '<?php\n\nnamespace Fixture\\Tests;\n\nuse Testo\\Test;\n\nfinal class ScratchTest {\n}\n');
      assert.equal(vscode.window.activeTextEditor?.document.uri.fsPath, fixture('tests/ScratchTest.php').fsPath);
      assert.equal(await vscode.commands.executeCommand('testo.newTest', fixture('tests'), { name: 'ScratchTest' }), undefined);
    });

    it('creates the test of a class with a method per chosen method, and refuses a Testo class', async () => {
      fs.mkdirSync(fixture('src/Gen').fsPath, { recursive: true });
      fs.writeFileSync(fixture('src/Gen/Calc.php').fsPath, '<?php\nnamespace Fixture\\Gen;\n\nfinal class Calc\n{\n    public function add(): int { return 1; }\n}\n');
      const answers = { methods: ['add'], path: 'tests/Gen/CalcTest.php' };
      const file = await vscode.commands.executeCommand<vscode.Uri | undefined>('testo.newTestForClass', fixture('src/Gen/Calc.php'), answers);
      assert.equal(file?.fsPath, fixture('tests/Gen/CalcTest.php').fsPath);
      const text = fs.readFileSync(fixture('tests/Gen/CalcTest.php').fsPath, 'utf8');
      assert.ok(text.includes('namespace Fixture\\Tests\\Gen;\n\nuse Fixture\\Gen\\Calc;\nuse Testo\\Test;\n'), text);
      assert.ok(text.includes('    #[Test]\n    public function testAdd(): void\n'), text);
      assert.equal(await vscode.commands.executeCommand('testo.newTestForClass', fixture('tests/CalculatorTest.php'), { methods: [], path: 'tests/XTest.php' }), undefined);
      assert.equal(fs.existsSync(fixture('tests/XTest.php').fsPath), false);
    });

    it('takes the class at the cursor when the editor context menu passes the active document, and refuses a bad path', async () => {
      fs.mkdirSync(fixture('src/Gen').fsPath, { recursive: true });
      fs.writeFileSync(
        fixture('src/Gen/Two.php').fsPath,
        '<?php\nnamespace Fixture\\Gen;\n\nfinal class First\n{\n    public function one(): int { return 1; }\n}\n\nfinal class Second\n{\n    public function two(): int { return 2; }\n}\n',
      );
      const editor = await vscode.window.showTextDocument(fixture('src/Gen/Two.php'));
      editor.selection = new vscode.Selection(10, 8, 10, 8);
      const file = await vscode.commands.executeCommand<vscode.Uri | undefined>('testo.newTestForClass', editor.document.uri, { methods: ['two'], path: 'tests/Gen/SecondTest.php' });
      assert.equal(file?.fsPath, fixture('tests/Gen/SecondTest.php').fsPath);
      const text = fs.readFileSync(fixture('tests/Gen/SecondTest.php').fsPath, 'utf8');
      assert.ok(text.includes('use Fixture\\Gen\\Second;\n') && text.includes('final class SecondTest'), text);
      const again = await vscode.window.showTextDocument(fixture('src/Gen/Two.php'));
      again.selection = new vscode.Selection(10, 8, 10, 8);
      assert.equal(await vscode.commands.executeCommand('testo.newTestForClass', again.document.uri, { methods: [], path: 'tests/Gen/my-test.php' }), undefined);
      assert.equal(fs.existsSync(fixture('tests/Gen/my-test.php').fsPath), false);
    });
  });
});
