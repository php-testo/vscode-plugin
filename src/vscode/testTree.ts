import * as vscode from 'vscode';
import type { Parser } from 'web-tree-sitter';
import { duplicateLine, errorLine, fileLine, scanLine } from '../discovery/discoveryLog';
import type { DiscoveryRules } from '../discovery/findTests';
import { itemsOf, type ItemSpec } from '../discovery/testItems';
import { inSlices } from '../discovery/timeSlices';
import { WorkspaceIndex } from '../discovery/workspaceIndex';
import type { SymbolTable } from '../discovery/symbols';
import { normalizePath, testId, type TestLocation } from '../testo/locationHint';
import { retainedCreated, type CreatedItem } from '../testo/resultPlacement';
import type { DiscoveryLog, SuiteConfigs } from './suiteConfigs';
import { filesOf, isInScope, watchTree } from './treeWatch';

/**
 * The Test Explorer tree: a file, its test classes with their methods, and its test functions; under a test, its
 * kinds, providers, data sets, inline tests and benches. Each item's id is
 * {@link testId} of its location, so a test Testo reports finds the item it came from.
 */
export class TestTree implements vscode.Disposable {
  private readonly locations = new WeakMap<vscode.TestItem, TestLocation>();
  /** For an item of an abstract class: the tests Testo runs for it in the subclasses (spec S2, criterion 23). */
  private readonly copies = new WeakMap<vscode.TestItem, readonly TestLocation[]>();
  private readonly kinds = new WeakMap<vscode.TestItem, readonly string[]>();
  private readonly disposables: vscode.Disposable[] = [];
  /** Per file path, the items made from results, in the order they were made. */
  private readonly created = new Map<string, CreatedItem[]>();
  /** The file items made for a result in a file with no test the tree found. */
  private readonly filesFromOutput = new Set<string>();
  /** Every PHP file in scope, so a test is found through parents, traits and providers in other files. */
  private index: WorkspaceIndex;
  private readonly filesChanged = new vscode.EventEmitter<void>();
  /** Fires when a file item may have been added or removed. */
  readonly onDidChangeFiles = this.filesChanged.event;

  constructor(
    private readonly controller: vscode.TestController,
    private readonly parser: Parser,
    private readonly log: DiscoveryLog,
    private readonly configs: SuiteConfigs,
  ) {
    this.index = new WorkspaceIndex(parser);
  }

  /** The classes and functions of every PHP file in scope, as the index holds them now (spec S24, Q1). */
  symbols(): SymbolTable {
    return this.index.symbolTable();
  }

  /** The location an item stands for; undefined for an item this tree did not make. */
  locationOf(item: vscode.TestItem): TestLocation | undefined {
    return this.locations.get(item);
  }

  /** The tests Testo runs for an item of an abstract class, one per subclass; undefined for any other item. */
  copiesOf(item: vscode.TestItem): readonly TestLocation[] | undefined {
    return this.copies.get(item);
  }

  /** The kinds of the method or function test at [location]; undefined for any other item (S6 criterion 4). */
  kindsOf(location: TestLocation): readonly string[] | undefined {
    const item = this.itemById(testId(location));
    return item === undefined ? undefined : this.kinds.get(item);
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
    this.filesChanged.fire();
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

  /** The run types of the items in [uri] other than a method's or a function's, such as `rector-fixture` (spec S20, criterion 7). */
  runTypesUnder(uri: vscode.Uri): string[] {
    const types = new Set<string>();
    const visit = (item: vscode.TestItem): void => {
      const runType = this.locations.get(item)?.runType;
      if (runType !== undefined) {
        types.add(runType);
      }
      item.children.forEach(visit);
    };
    this.itemsUnder(uri).forEach(visit);
    return [...types];
  }

  /** Rebuilds the tree from the files in scope; a file that left the scope or the disk leaves the tree. */
  async discoverAll(): Promise<void> {
    this.configs.clear();
    const folders = vscode.workspace.workspaceFolders ?? [];
    const files = (
      await Promise.all(
        folders.map(async (folder) => {
          this.configs.of(folder);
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
    const sources = await Promise.all(files.map(async (uri) => ({ uri, source: await this.readSource(uri) })));
    // A file edited, saved or deleted during the slices below keeps that newer state: setAll does not read it again,
    // and the rebuild that follows covers it (#529).
    this.index = new WorkspaceIndex(this.parser);
    await this.index.setAll(sources.flatMap(({ uri, source }) => (source === undefined ? [] : [[normalizePath(uri.fsPath), source] as const])));
    await inSlices(sources, ({ uri, source }) => {
      if (source === undefined) {
        this.remove(uri);
      } else {
        this.rebuild(uri, 'info');
      }
    });
    this.warnDuplicates();
  }

  private warnDuplicates(): void {
    for (const duplicate of this.index.newDuplicates()) {
      this.log.warn(duplicateLine(duplicate));
    }
  }

  /** Keeps the tree in step with saved files, documents being edited, folders and the scope settings. */
  watch(): void {
    this.disposables.push(...watchTree(this));
  }

  isConfigFile(uri: vscode.Uri): boolean {
    return this.configs.isConfigFile(uri);
  }

  /** A folder deleted, or renamed away: every file under it leaves the index and the tree (spec S2, criterion 28). */
  removeFolder(uri: vscode.Uri): void {
    const folder = normalizePath(uri.fsPath).replace(/\/+$/, '');
    // Every file item is of an indexed file or of a result: a path that holds neither, such as one of the thousands a
    // `composer update` deletes, is skipped without a scan of the roots (#530).
    const holdsResultFile = [...this.filesFromOutput].some((path) => path.startsWith(`${folder}/`));
    if (!this.index.hasPathsUnder(folder) && !holdsResultFile) {
      return;
    }
    for (const path of this.index.pathsUnder(folder)) {
      this.remove(vscode.Uri.file(path));
    }
    for (const root of this.roots()) {
      const path = this.locationOf(root)?.path;
      if (path?.startsWith(`${folder}/`) === true) {
        this.removeItems(path);
      }
    }
  }

  /** A saved PHP file: the Testo config file or a file it requires rebuilds the whole tree, any other file itself. */
  async changedOnDisk(uri: vscode.Uri): Promise<void> {
    if (this.configs.isConfigFile(uri)) {
      await this.discoverAll();
    } else {
      await this.updateFromDisk(uri);
    }
  }

  private async updateFromDisk(uri: vscode.Uri): Promise<void> {
    if (!isInScope(uri)) {
      this.remove(uri);
      return;
    }
    const source = await this.readSource(uri);
    if (source === undefined) {
      this.remove(uri);
    } else {
      this.update(uri, source, 'info');
    }
  }

  /** The text of [uri] on disk; undefined, and logged, when it cannot be read. */
  private async readSource(uri: vscode.Uri): Promise<string | undefined> {
    try {
      return new TextDecoder().decode(await vscode.workspace.fs.readFile(uri));
    } catch (error) {
      this.log.error(errorLine(`Cannot read ${normalizePath(uri.fsPath)}`, error));
      return undefined;
    }
  }

  /**
   * Rebuilds the items of one file from its text, and of the files that depend on it (spec S2, criterion 27); a file
   * with no tests leaves the tree. A file read from disk is logged at [level] info, an edit at trace, so typing does
   * not flood the log.
   */
  update(uri: vscode.Uri, source: string, level: 'info' | 'trace' = 'trace'): void {
    const dependants = this.index.update(normalizePath(uri.fsPath), source);
    this.rebuild(uri, level);
    this.rebuildAll(dependants, level);
    this.warnDuplicates();
  }

  private rebuildAll(paths: readonly string[], level: 'info' | 'trace'): void {
    for (const path of paths) {
      this.rebuild(vscode.Uri.file(path), level);
    }
  }

  /** Rebuilds the items of one file from the index. */
  private rebuild(uri: vscode.Uri, level: 'info' | 'trace'): void {
    const path = normalizePath(uri.fsPath);
    const rulesFor = (file: string): DiscoveryRules | undefined => this.configs.rulesFor(file);
    // A file outside every suite location is never scanned by Testo (spec S2, assumption 6).
    const rules = rulesFor(path);
    const found = rules === undefined ? undefined : this.index.testsOf(path, rulesFor);
    this.log[level](fileLine(path, found));
    const specs = found === undefined ? [] : itemsOf(path, found);
    if (specs.length === 0 && !this.filesFromOutput.has(path)) {
      this.removeItems(path);
      return;
    }
    const file = this.item({ path }, vscode.workspace.asRelativePath(uri, false), uri);
    file.children.replace(specs.map((spec) => this.specItem(spec)));
    this.controller.items.add(file);
    this.restoreCreated(path);
    this.filesChanged.fire();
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

  /** A file deleted or out of the scope: it leaves the index and the tree. */
  remove(uri: vscode.Uri): void {
    const path = normalizePath(uri.fsPath);
    const dependants = this.index.delete(path);
    this.removeItems(path);
    this.rebuildAll(dependants, 'info');
    this.warnDuplicates();
  }

  /** The file's items leave the tree; the file stays in the index, where it may hold a parent or a provider. */
  private removeItems(path: string): void {
    this.created.delete(path);
    this.filesFromOutput.delete(path);
    this.controller.items.delete(testId({ path }));
    this.filesChanged.fire();
  }

  private specItem(spec: ItemSpec): vscode.TestItem {
    const item = this.item(spec.location, spec.label, vscode.Uri.file(spec.file), spec);
    item.tags = spec.tags.map((tag) => new vscode.TestTag(tag));
    if (spec.runsIn !== undefined) {
      this.copies.set(item, spec.runsIn);
    }
    if (spec.kinds !== undefined) {
      this.kinds.set(item, spec.kinds);
    }
    item.children.replace(spec.children.map((child) => this.specItem(child)));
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
    this.filesChanged.dispose();
    for (const disposable of this.disposables) {
      disposable.dispose();
    }
  }
}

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
