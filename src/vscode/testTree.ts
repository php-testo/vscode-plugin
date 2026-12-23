import * as vscode from 'vscode';
import type { Parser } from 'web-tree-sitter';
import { findTests, type FoundDeclaration } from '../discovery/findTests';
import { normalizePath, testId, type TestLocation } from '../testo/locationHint';
import { readSettings } from './settings';

/** Files that cannot hold a Testo test are not parsed: every attribute and convention name contains one of these. */
const MAY_HOLD_TESTS = /test|bench/i;

/**
 * The Test Explorer tree: a file, its test classes with their methods, and its test functions. Each item's id is
 * {@link testId} of its location, so a test Testo reports finds the item it came from.
 */
export class TestTree implements vscode.Disposable {
  private readonly locations = new WeakMap<vscode.TestItem, TestLocation>();
  private readonly disposables: vscode.Disposable[] = [];

  constructor(
    private readonly controller: vscode.TestController,
    private readonly parser: Parser,
  ) {}

  /** The location an item stands for; undefined for an item this tree did not make. */
  locationOf(item: vscode.TestItem): TestLocation | undefined {
    return this.locations.get(item);
  }

  /** The item of a reported location, or of its nearest enclosing declaration. */
  findItem(location: TestLocation): vscode.TestItem | undefined {
    const file = this.controller.items.get(testId({ path: location.path }));
    if (file === undefined || location.symbol === undefined) {
      return file;
    }
    const symbol = file.children.get(testId({ path: location.path, symbol: location.symbol }));
    if (symbol === undefined || location.member === undefined) {
      return symbol;
    }
    return symbol.children.get(testId({ path: location.path, symbol: location.symbol, member: location.member }));
  }

  /** A child for one data set under [parent], made on first report: data sets are only known once they run. */
  dataSetItem(parent: vscode.TestItem, location: TestLocation, label: string): vscode.TestItem {
    const id = testId(location);
    const existing = parent.children.get(id);
    if (existing !== undefined) {
      return existing;
    }
    const item = this.controller.createTestItem(id, label, parent.uri);
    if (parent.range !== undefined) {
      item.range = parent.range;
    }
    this.locations.set(item, location);
    parent.children.add(item);
    return item;
  }

  /** The file items in [uri], a file or a directory. */
  itemsUnder(uri: vscode.Uri): vscode.TestItem[] {
    const root = normalizePath(uri.fsPath).replace(/\/$/, '');
    const items: vscode.TestItem[] = [];
    this.controller.items.forEach((item) => {
      const path = this.locations.get(item)?.path;
      if (path !== undefined && (path === root || path.startsWith(`${root}/`))) {
        items.push(item);
      }
    });
    return items;
  }

  async discoverAll(): Promise<void> {
    const folders = vscode.workspace.workspaceFolders ?? [];
    await Promise.all(folders.map((folder) => this.discoverFolder(folder)));
  }

  private async discoverFolder(folder: vscode.WorkspaceFolder): Promise<void> {
    const settings = readSettings(folder.uri);
    const include = new vscode.RelativePattern(folder, settings.include);
    const files = await vscode.workspace.findFiles(include, settings.exclude);
    await Promise.all(files.map((uri) => this.updateFromDisk(uri)));
  }

  /** Keeps the tree in step with saved files and with documents being edited. */
  watch(): void {
    const watcher = vscode.workspace.createFileSystemWatcher('**/*.php');
    watcher.onDidCreate((uri) => void this.updateFromDisk(uri), undefined, this.disposables);
    watcher.onDidChange((uri) => void this.updateFromDisk(uri), undefined, this.disposables);
    watcher.onDidDelete(
      (uri) => {
        this.remove(uri);
      },
      undefined,
      this.disposables,
    );
    vscode.workspace.onDidChangeTextDocument(
      (event) => {
        if (event.document.languageId === 'php' && event.document.uri.scheme === 'file') {
          this.update(event.document.uri, event.document.getText());
        }
      },
      undefined,
      this.disposables,
    );
    this.disposables.push(watcher);
  }

  private async updateFromDisk(uri: vscode.Uri): Promise<void> {
    if (isExcluded(uri)) {
      return;
    }
    try {
      const bytes = await vscode.workspace.fs.readFile(uri);
      this.update(uri, new TextDecoder().decode(bytes));
    } catch {
      this.remove(uri);
    }
  }

  /** Rebuilds the items of one file from its text; a file with no tests leaves the tree. */
  update(uri: vscode.Uri, source: string): void {
    const path = normalizePath(uri.fsPath);
    const found = MAY_HOLD_TESTS.test(source) ? findTests(source, this.parser) : { classes: [], functions: [] };
    if (found.classes.length === 0 && found.functions.length === 0) {
      this.remove(uri);
      return;
    }
    const file = this.item({ path }, vscode.workspace.asRelativePath(uri, false), uri);
    file.children.replace([
      ...found.classes.map((cls) => {
        const location = { path, symbol: cls.fqn };
        const item = this.item(location, cls.name, uri, cls);
        item.children.replace(
          cls.methods.map((method) => this.item({ ...location, member: method.name }, method.name, uri, method)),
        );
        return item;
      }),
      ...found.functions.map((fn) => this.item({ path, symbol: fn.fqn }, fn.name, uri, fn)),
    ]);
    this.controller.items.add(file);
  }

  private remove(uri: vscode.Uri): void {
    this.controller.items.delete(testId({ path: normalizePath(uri.fsPath) }));
  }

  private item(location: TestLocation, label: string, uri: vscode.Uri, declaration?: FoundDeclaration): vscode.TestItem {
    const item = this.controller.createTestItem(testId(location), label, uri);
    if (declaration !== undefined) {
      item.range = new vscode.Range(declaration.line, 0, declaration.endLine, 0);
    }
    this.locations.set(item, location);
    return item;
  }

  dispose(): void {
    for (const disposable of this.disposables) {
      disposable.dispose();
    }
  }
}

function isExcluded(uri: vscode.Uri): boolean {
  return /[\\/](vendor|node_modules|\.git)[\\/]/.test(uri.fsPath);
}
