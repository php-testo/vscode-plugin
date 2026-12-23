import { relative } from 'node:path';
import * as vscode from 'vscode';
import type { Parser } from 'web-tree-sitter';
import { inScope } from '../discovery/fileScope';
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

  /** The file items of the whole tree. */
  roots(): vscode.TestItem[] {
    const items: vscode.TestItem[] = [];
    this.controller.items.forEach((item) => {
      items.push(item);
    });
    return items;
  }

  /** The children a run can select one by one; a data set runs only with its test. */
  selectableChildren(item: vscode.TestItem): vscode.TestItem[] {
    const children: vscode.TestItem[] = [];
    item.children.forEach((child) => {
      if (this.locations.get(child)?.coordinates === undefined) {
        children.push(child);
      }
    });
    return children;
  }

  /** The file items in [uri], a file or a directory. */
  itemsUnder(uri: vscode.Uri): vscode.TestItem[] {
    const root = normalizePath(uri.fsPath).replace(/\/$/, '');
    return this.roots().filter((item) => {
      const path = this.locations.get(item)?.path;
      return path !== undefined && (path === root || path.startsWith(`${root}/`));
    });
  }

  /** Rebuilds the tree from the files in scope; a file that left the scope or the disk leaves the tree. */
  async discoverAll(): Promise<void> {
    const folders = vscode.workspace.workspaceFolders ?? [];
    const files = (await Promise.all(folders.map((folder) => filesOf(folder)))).flat();
    const kept = new Set(files.map((uri) => testId({ path: normalizePath(uri.fsPath) })));
    const stale: string[] = [];
    this.controller.items.forEach((item) => {
      if (!kept.has(item.id)) {
        stale.push(item.id);
      }
    });
    for (const id of stale) {
      this.controller.items.delete(id);
    }
    await Promise.all(files.map((uri) => this.updateFromDisk(uri)));
  }

  /** Keeps the tree in step with saved files, documents being edited and the scope settings. */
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
        const { uri } = event.document;
        if (event.document.languageId !== 'php' || uri.scheme !== 'file') {
          return;
        }
        if (isInScope(uri)) {
          this.update(uri, event.document.getText());
        } else {
          this.remove(uri);
        }
      },
      undefined,
      this.disposables,
    );
    vscode.workspace.onDidChangeConfiguration(
      (event) => {
        if (event.affectsConfiguration('testo.include') || event.affectsConfiguration('testo.exclude')) {
          void this.discoverAll();
        }
      },
      undefined,
      this.disposables,
    );
    this.disposables.push(watcher);
  }

  private async updateFromDisk(uri: vscode.Uri): Promise<void> {
    if (!isInScope(uri)) {
      this.remove(uri);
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

async function filesOf(folder: vscode.WorkspaceFolder): Promise<vscode.Uri[]> {
  const settings = readSettings(folder.uri);
  return vscode.workspace.findFiles(new vscode.RelativePattern(folder, settings.include), settings.exclude);
}

/** Whether `testo.include` and `testo.exclude` of the file's workspace folder let it in; outside every folder, no. */
function isInScope(uri: vscode.Uri): boolean {
  const folder = vscode.workspace.getWorkspaceFolder(uri);
  return folder !== undefined && inScope(relative(folder.uri.fsPath, uri.fsPath), readSettings(folder.uri));
}
