import * as path from 'node:path';
import * as vscode from 'vscode';
import type { Parser } from 'web-tree-sitter';
import { readDeclarations, type DeclaredClass } from '../discovery/declarations';
import { isTestoClass } from '../discovery/testoFile';
import type { DiscoveryRules } from '../discovery/testoRules';
import { classAtLine, namespaceOf, readPsr4, testableMethods, testClassName, testFilePath, testFileText, testPlaceFor, type Psr4Mapping, type TestFile } from '../testo/newTest';

/** Answers given in place of the prompts, as the extension tests pass them. */
export interface NewTestAnswers {
  readonly name?: string;
  readonly methods?: readonly string[];
  /** The test path relative to the workspace folder. */
  readonly path?: string;
}

/** «Testo: New Test…» and «Testo: New Test for Class» (spec S8, criteria 6–8): a thin adapter over `newTest.ts`. */
export function registerNewTestCommands(parser: Parser, rulesFor: (path: string) => DiscoveryRules | undefined): vscode.Disposable[] {
  return [
    vscode.commands.registerCommand('testo.newTest', (folder?: vscode.Uri, answers?: NewTestAnswers) => newTest(folder, answers)),
    vscode.commands.registerCommand('testo.newTestForClass', (file?: vscode.Uri, answers?: NewTestAnswers) =>
      newTestForClass(parser, rulesFor, file, answers),
    ),
  ];
}

async function newTest(target: vscode.Uri | undefined, answers: NewTestAnswers | undefined): Promise<vscode.Uri | undefined> {
  const folder = target ?? (await pickFolder());
  const root = folder === undefined ? undefined : vscode.workspace.getWorkspaceFolder(folder);
  if (folder === undefined || root === undefined) {
    return undefined;
  }
  const typed = answers?.name ?? (await vscode.window.showInputBox({
    title: 'New Testo Test',
    prompt: 'The test class name; Test is appended when missing',
    validateInput: (value) => (testClassName(value) === undefined ? 'Enter a PHP class name' : undefined),
  }));
  const className = typed === undefined ? undefined : testClassName(typed);
  if (className === undefined) {
    return undefined;
  }
  const relative = path.relative(root.uri.fsPath, folder.fsPath).replace(/\\/g, '/');
  const namespace = namespaceOf(relative, await psr4Of(root));
  return create(vscode.Uri.joinPath(folder, `${className}.php`), { className, ...(namespace === undefined ? {} : { namespace }) });
}

async function newTestForClass(
  parser: Parser,
  rulesFor: (path: string) => DiscoveryRules | undefined,
  target: vscode.Uri | undefined,
  answers: NewTestAnswers | undefined,
): Promise<vscode.Uri | undefined> {
  const editor = vscode.window.activeTextEditor;
  const uri = target ?? editor?.document.uri;
  const root = uri === undefined ? undefined : vscode.workspace.getWorkspaceFolder(uri);
  if (uri === undefined || root === undefined) {
    return undefined;
  }
  const document = await vscode.workspace.openTextDocument(uri);
  const declarations = readDeclarations(document.getText(), parser);
  // The editor's context menu passes the editor's own resource: that is the editor case too.
  const fromEditor = editor !== undefined && (target === undefined || target.toString() === editor.document.uri.toString());
  const atCursor = fromEditor ? classAtLine(declarations, editor.selection.active.line) : undefined;
  const cls = atCursor ?? (await pickClass(declarations.classes.filter((each) => each.kind === 'class')));
  if (cls === undefined) {
    return undefined;
  }
  if (isTestoClass(cls, rulesFor(uri.fsPath) ?? {})) {
    void vscode.window.showInformationMessage(`${cls.name} is already a Testo test class.`);
    return undefined;
  }
  const methods = answers?.methods ?? (await pickMethods(testableMethods(cls)));
  if (methods === undefined) {
    return undefined;
  }
  const mappings = await psr4Of(root);
  const proposed = testPlaceFor(cls.fqn, mappings).path;
  const typed =
    answers?.path ??
    (await vscode.window.showInputBox({
      title: 'New Test for Class',
      prompt: 'The test file',
      value: proposed,
      validateInput: (value) => {
        const checked = testFilePath(value);
        return 'error' in checked ? checked.error : undefined;
      },
    }));
  const chosen = typed === undefined ? undefined : testFilePath(typed);
  if (chosen === undefined) {
    return undefined;
  }
  if ('error' in chosen) {
    void vscode.window.showErrorMessage(chosen.error);
    return undefined;
  }
  const file = vscode.Uri.joinPath(root.uri, chosen.path);
  const namespace = namespaceOf(path.posix.dirname(chosen.path), mappings);
  return create(file, {
    className: chosen.className,
    tested: cls.fqn.replace(/^\\/, ''),
    methods,
    ...(namespace === undefined ? {} : { namespace }),
  });
}

/** Writes [file] from the template and opens it; an existing file is refused (criterion 6). */
async function create(file: vscode.Uri, content: TestFile): Promise<vscode.Uri | undefined> {
  if (await exists(file)) {
    void vscode.window.showErrorMessage(`${path.basename(file.fsPath)} already exists.`);
    return undefined;
  }
  await vscode.workspace.fs.writeFile(file, new TextEncoder().encode(testFileText(content)));
  await vscode.window.showTextDocument(file);
  return file;
}

async function psr4Of(root: vscode.WorkspaceFolder): Promise<Psr4Mapping[]> {
  try {
    return readPsr4(new TextDecoder().decode(await vscode.workspace.fs.readFile(vscode.Uri.joinPath(root.uri, 'composer.json'))));
  } catch {
    return [];
  }
}

async function exists(file: vscode.Uri): Promise<boolean> {
  try {
    await vscode.workspace.fs.stat(file);
    return true;
  } catch {
    return false;
  }
}

async function pickFolder(): Promise<vscode.Uri | undefined> {
  const picked = await vscode.window.showOpenDialog({ canSelectFolders: true, canSelectFiles: false, title: 'New Testo Test: the folder' });
  return picked?.[0];
}

async function pickClass(classes: readonly DeclaredClass[]): Promise<DeclaredClass | undefined> {
  if (classes.length <= 1) {
    return classes[0];
  }
  const picked = await vscode.window.showQuickPick(classes.map((cls) => ({ label: cls.name, description: cls.fqn, cls })), { title: 'New Test for Class' });
  return picked?.cls;
}

async function pickMethods(methods: readonly string[]): Promise<string[] | undefined> {
  if (methods.length === 0) {
    return [];
  }
  const picked = await vscode.window.showQuickPick(methods.map((label) => ({ label })), { canPickMany: true, title: 'Methods to test' });
  return picked?.map((each) => each.label);
}
