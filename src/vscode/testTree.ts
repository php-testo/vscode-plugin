import { existsSync, readFileSync } from 'node:fs';
import { relative } from 'node:path';
import * as vscode from 'vscode';
import type { Parser } from 'web-tree-sitter';
import { configLines, errorLine, fileLine, scanLine } from '../discovery/discoveryLog';
import { inScope } from '../discovery/fileScope';
import { findTests, type FoundChild, type FoundTest } from '../discovery/findTests';
import { configFileOf, readTestoConfig, rulesForFile, type TestoSuites } from '../discovery/testoConfig';
import { normalizePath, testId, type TestLocation } from '../testo/locationHint';
import { retainedCreated, type CreatedItem } from '../testo/resultPlacement';
import { runPathsOf } from './runPaths';
import { readSettings } from './settings';

/**
 * The Test Explorer tree: a file, its test classes with their methods, and its test functions; under a test, its
 * kinds, providers, data sets, inline tests and benches. Each item's id is
 * {@link testId} of its location, so a test Testo reports finds the item it came from.
 */
export class TestTree implements vscode.Disposable {
  private readonly locations = new WeakMap<vscode.TestItem, TestLocation>();
  private readonly disposables: vscode.Disposable[] = [];
  /** Per file path, the items made from results, in the order they were made. */
  private readonly created = new Map<string, CreatedItem[]>();
  /** The file items made for a result in a file with no test the tree found. */
  private readonly filesFromOutput = new Set<string>();
  /** Per workspace folder path, what its Testo config file says; read again when the config changes. */
  private readonly configs = new Map<string, TestoSuites>();

  constructor(
    private readonly controller: vscode.TestController,
    private readonly parser: Parser,
    private readonly log: DiscoveryLog,
  ) {}

  /** The location an item stands for; undefined for an item this tree did not make. */
  locationOf(item: vscode.TestItem): TestLocation | undefined {
    return this.locations.get(item);
  }

  /** The item with [id], anywhere under the file item its id starts with. */
  itemById(id: string): vscode.TestItem | undefined {
    const file = this.roots().find((root) => id === root.id || id.startsWith(`${root.id}::`));
    return file === undefined ? undefined : findDescendant(file, id);
  }

  /** The file item of [path], made if missing for a result in a file the tree does not list. */
  fileItem(path: string): vscode.TestItem {
    const existing = this.controller.items.get(testId({ path }));
    if (existing !== undefined) {
      return existing;
    }
    const uri = vscode.Uri.file(path);
    const file = this.item({ path }, vscode.workspace.asRelativePath(uri, false), uri);
    this.filesFromOutput.add(path);
    this.controller.items.add(file);
    return file;
  }

  /** Adds an item made from a result; it stays when its file is read again, as long as its parent does. */
  addCreated(created: CreatedItem): vscode.TestItem | undefined {
    const { path } = created.location;
    const parent = created.parentId === testId({ path }) ? this.fileItem(path) : this.itemById(created.parentId);
    if (parent === undefined) {
      return undefined;
    }
    const item = this.controller.createTestItem(created.id, created.label, parent.uri);
    if (parent.range !== undefined) {
      item.range = parent.range;
    }
    this.locations.set(item, created.location);
    parent.children.add(item);
    this.created.set(path, [...(this.created.get(path) ?? []).filter((other) => other.id !== created.id), created]);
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

  /** The children of [item]; each runs on its own, data sets included. */
  childrenOf(item: vscode.TestItem): vscode.TestItem[] {
    const children: vscode.TestItem[] = [];
    item.children.forEach((child) => {
      children.push(child);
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
    this.configs.clear();
    const folders = vscode.workspace.workspaceFolders ?? [];
    const files = (
      await Promise.all(
        folders.map(async (folder) => {
          this.configOf(folder);
          const found = await filesOf(folder);
          this.log.info(scanLine(normalizePath(folder.uri.fsPath), found.length));
          return found;
        }),
      )
    ).flat();
    const kept = new Set(files.map((uri) => testId({ path: normalizePath(uri.fsPath) })));
    const stale: vscode.TestItem[] = [];
    this.controller.items.forEach((item) => {
      if (!kept.has(item.id)) {
        stale.push(item);
      }
    });
    for (const item of stale) {
      const path = this.locations.get(item)?.path;
      if (path !== undefined) {
        this.remove(vscode.Uri.file(path));
      }
    }
    await Promise.all(files.map((uri) => this.updateFromDisk(uri)));
  }

  /** Keeps the tree in step with saved files, documents being edited and the scope settings. */
  watch(): void {
    const watcher = vscode.workspace.createFileSystemWatcher('**/*.php');
    watcher.onDidCreate((uri) => void this.changedOnDisk(uri), undefined, this.disposables);
    watcher.onDidChange((uri) => void this.changedOnDisk(uri), undefined, this.disposables);
    watcher.onDidDelete(
      (uri) => {
        if (this.isConfigFile(uri)) {
          void this.discoverAll();
        } else {
          this.remove(uri);
        }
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
        const settings = ['include', 'exclude', 'config', 'cwd', 'executable'];
        if (settings.some((name) => event.affectsConfiguration(`testo.${name}`))) {
          void this.discoverAll();
        }
      },
      undefined,
      this.disposables,
    );
    this.disposables.push(watcher);
  }

  /** A saved PHP file: the Testo config file or a file it requires rebuilds the whole tree, any other file itself. */
  private async changedOnDisk(uri: vscode.Uri): Promise<void> {
    if (this.isConfigFile(uri)) {
      await this.discoverAll();
    } else {
      await this.updateFromDisk(uri);
    }
  }

  /** Whether [uri] is a file the suites were read from, or a `testo.php` that may become the config file. */
  private isConfigFile(uri: vscode.Uri): boolean {
    const path = normalizePath(uri.fsPath);
    return path.endsWith('/testo.php') || [...this.configs.values()].some((config) => config.files.includes(path));
  }

  /** What the Testo config of [folder] says, read once until the config changes. */
  private configOf(folder: vscode.WorkspaceFolder): TestoSuites {
    const known = this.configs.get(folder.uri.fsPath);
    if (known !== undefined) {
      return known;
    }
    const paths = runPathsOf(folder, readSettings(folder.uri));
    const configFile = configFileOf({
      runDirectory: paths.cwd,
      ...(paths.config === undefined ? {} : { config: paths.config }),
      exists: existsSync,
    });
    const config = readTestoConfig({ runDirectory: paths.cwd, configFile, readFile, parser: this.parser });
    this.configs.set(folder.uri.fsPath, config);
    const reading = { folder: normalizePath(folder.uri.fsPath), runDirectory: normalizePath(paths.cwd), configFile, config };
    for (const line of configLines(reading)) {
      this.log.info(line);
    }
    return config;
  }

  private async updateFromDisk(uri: vscode.Uri): Promise<void> {
    if (!isInScope(uri)) {
      this.remove(uri);
      return;
    }
    try {
      const bytes = await vscode.workspace.fs.readFile(uri);
      this.update(uri, new TextDecoder().decode(bytes), 'info');
    } catch (error) {
      this.log.error(errorLine(`Cannot read ${normalizePath(uri.fsPath)}`, error));
      this.remove(uri);
    }
  }

  /**
   * Rebuilds the items of one file from its text; a file with no tests leaves the tree. A file read from disk is
   * logged at [level] info, an edit at trace, so typing does not flood the log.
   */
  update(uri: vscode.Uri, source: string, level: 'info' | 'trace' = 'trace'): void {
    const path = normalizePath(uri.fsPath);
    const folder = vscode.workspace.getWorkspaceFolder(uri);
    const rules = folder === undefined ? undefined : rulesForFile(path, this.configOf(folder));
    // A file outside every suite location is never scanned by Testo (spec S2, assumption 6).
    const found = rules === undefined ? { classes: [], functions: [] } : findTests(source, this.parser, rules);
    this.log[level](fileLine(path, rules === undefined ? undefined : found));
    if (found.classes.length === 0 && found.functions.length === 0 && !this.filesFromOutput.has(path)) {
      this.remove(uri);
      return;
    }
    const file = this.item({ path }, vscode.workspace.asRelativePath(uri, false), uri);
    file.children.replace([
      ...found.classes.map((cls) => {
        const location = cls.runType === undefined ? { path, symbol: cls.fqn } : { path, symbol: cls.fqn, runType: cls.runType };
        const item = this.item(location, cls.name, uri, cls);
        item.children.replace(
          cls.methods.map((method) => this.testItem({ path, symbol: cls.fqn, member: method.name }, method.name, uri, method)),
        );
        return item;
      }),
      ...found.functions.map((fn) => this.testItem({ path, symbol: fn.fqn }, fn.name, uri, fn)),
    ]);
    this.controller.items.add(file);
    this.restoreCreated(path);
  }

  /** Puts back the items made from results under the parents the new reading still has. */
  private restoreCreated(path: string): void {
    const created = this.created.get(path) ?? [];
    this.created.delete(path);
    const exists = (id: string): boolean => this.itemById(id) !== undefined;
    for (const item of retainedCreated(created, exists)) {
      if (!exists(item.id)) {
        this.addCreated(item);
      }
    }
  }

  private remove(uri: vscode.Uri): void {
    const path = normalizePath(uri.fsPath);
    this.created.delete(path);
    this.filesFromOutput.delete(path);
    this.controller.items.delete(testId({ path }));
  }

  /** A method or function item with its tags, and the items under it with the same tags. */
  private testItem(location: TestLocation, label: string, uri: vscode.Uri, test: FoundTest): vscode.TestItem {
    const tags = test.tags.map((tag) => new vscode.TestTag(tag));
    const item = this.item(location, label, uri, test);
    item.tags = tags;
    item.children.replace(test.children.map((child) => this.childItem(location, child, uri, tags)));
    return item;
  }

  private childItem(test: TestLocation, child: FoundChild, uri: vscode.Uri, tags: vscode.TestTag[]): vscode.TestItem {
    const location: TestLocation = {
      ...test,
      ...(child.coordinates === undefined ? {} : { coordinates: child.coordinates }),
      ...(child.kind === undefined ? {} : { kind: child.kind }),
    };
    const item = this.item(location, child.label, uri, child);
    item.tags = tags;
    item.children.replace(child.children.map((grandchild) => this.childItem(test, grandchild, uri, tags)));
    return item;
  }

  private item(location: TestLocation, label: string, uri: vscode.Uri, lines?: { line: number; endLine: number }): vscode.TestItem {
    const item = this.controller.createTestItem(testId(location), label, uri);
    if (lines !== undefined) {
      item.range = new vscode.Range(lines.line, 0, lines.endLine, 0);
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

/** Where the tree writes what discovery read and found: the Testo output channel. */
export type DiscoveryLog = Pick<vscode.LogOutputChannel, 'info' | 'trace' | 'error'>;

function findDescendant(item: vscode.TestItem, id: string): vscode.TestItem | undefined {
  if (item.id === id) {
    return item;
  }
  let found: vscode.TestItem | undefined;
  item.children.forEach((child) => {
    found ??= findDescendant(child, id);
  });
  return found;
}

function readFile(path: string): string | undefined {
  try {
    return readFileSync(path, 'utf8');
  } catch {
    return undefined;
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
