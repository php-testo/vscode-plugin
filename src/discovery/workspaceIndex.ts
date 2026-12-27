import type { Parser } from 'web-tree-sitter';
import { readDeclarations, type DeclaredClass, type FileDeclarations } from './declarations';
import { NameIndex, relatedFiles } from './dependants';
import { FolderCounts } from './folderCounts';
import { normalizePath } from '../testo/locationHint';
import { testsOf, type FoundTests, type Subclass } from './findTests';
import { inSlices, type SliceClock } from './timeSlices';
import { symbolsOf, type DuplicateClass, type SymbolTable } from './symbols';
import type { DiscoveryRules } from './testoRules';

/** The declarations of the workspace's PHP files, by path, and the tests they make. */
export class WorkspaceIndex {
  private readonly files = new Map<string, FileDeclarations>();
  private readonly folders = new FolderCounts();
  private readonly names = new NameIndex();
  private symbols: SymbolTable | undefined;
  /** While {@link setAll} runs: the paths set or deleted since it began. */
  private touched: Set<string> | undefined;
  /** The duplicates {@link newDuplicates} gave, by key, while they last. */
  private reported = new Set<string>();

  constructor(private readonly parser: Parser) {}

  /** Reads [path] from [source], as discovery does for every file at once. */
  set(path: string, source: string): void {
    this.touched?.add(path);
    this.store(path, source);
  }

  private store(path: string, source: string): void {
    const previous = this.files.get(path);
    if (previous === undefined) {
      this.folders.add(path);
    } else {
      this.names.delete(path, previous);
    }
    const declarations = readDeclarations(source, this.parser);
    this.files.set(path, declarations);
    this.names.add(path, declarations);
    this.symbols = undefined;
  }

  /** Reads every file of [sources], a whole workspace at start-up, in slices that let the extension host breathe. */
  async setAll(sources: Iterable<readonly [string, string]>, clock?: SliceClock): Promise<void> {
    // A file set or deleted between two slices is newer than the read [sources] came from: it is not read again.
    const touched = new Set<string>();
    this.touched = touched;
    try {
      await inSlices(
        sources,
        ([path, source]) => {
          if (!touched.has(path)) {
            this.store(path, source);
          }
        },
        clock,
      );
    } finally {
      if (this.touched === touched) {
        this.touched = undefined;
      }
    }
  }

  /** Reads [path] again from [source]; gives the other files to rebuild, those it was or is related to, in path order. */
  update(path: string, source: string): string[] {
    const before = this.files.has(path) ? relatedFiles(this.files, path, this.names) : new Set<string>();
    this.set(path, source);
    return sorted([...before, ...relatedFiles(this.files, path, this.names)]);
  }

  /** Forgets [path]: a file deleted or left out of the scope. Gives the other files to rebuild, in path order. */
  delete(path: string): string[] {
    this.touched?.add(path);
    const declarations = this.files.get(path);
    if (declarations === undefined) {
      return [];
    }
    const before = relatedFiles(this.files, path, this.names);
    this.files.delete(path);
    this.names.delete(path, declarations);
    this.folders.delete(path);
    this.symbols = undefined;
    return sorted(before);
  }

  /** The indexed files under the folder [folder], in path order. */
  pathsUnder(folder: string): string[] {
    if (!this.hasPathsUnder(folder)) {
      return [];
    }
    const prefix = `${normalizePath(folder).replace(/\/+$/, '')}/`;
    return sorted([...this.files.keys()].filter((path) => path.startsWith(prefix)));
  }

  /** Whether an indexed file lies under the folder [folder]: one lookup per segment of its path (#530). */
  hasPathsUnder(folder: string): boolean {
    return this.folders.has(normalizePath(folder));
  }

  /** The tests of [path]; [rulesFor] gives the rules of a file, undefined outside every suite. */
  testsOf(path: string, rulesFor: (path: string) => DiscoveryRules | undefined): FoundTests {
    const file = this.files.get(path);
    const rules = rulesFor(path);
    if (file === undefined || rules === undefined) {
      return { classes: [], functions: [] };
    }
    return testsOf(file, this.table(), rules, (cls) => this.subclassesOf(cls, rulesFor));
  }

  /** The class names declared twice that are new since the last call: each is reported once while it lasts. */
  newDuplicates(): DuplicateClass[] {
    const current = this.table().duplicates;
    const keyOf = (duplicate: DuplicateClass): string => [duplicate.fqn.toLowerCase(), duplicate.first, duplicate.other].join('|');
    const fresh = current.filter((duplicate) => !this.reported.has(keyOf(duplicate)));
    this.reported = new Set(current.map(keyOf));
    return fresh;
  }

  /** The concrete classes that extend [cls] at any depth and lie in a suite, in path order. */
  private subclassesOf(cls: DeclaredClass, rulesFor: (path: string) => DiscoveryRules | undefined): Subclass[] {
    const table = this.table();
    const subclasses: Subclass[] = [];
    for (const [path, file] of this.sortedFiles()) {
      const rules = rulesFor(path);
      for (const candidate of rules === undefined ? [] : file.classes) {
        if (candidate.kind === 'class' && !candidate.modifiers.has('abstract') && extendsClass(candidate, cls, table)) {
          subclasses.push({ cls: candidate, rules: rules ?? {} });
        }
      }
    }
    return subclasses;
  }

  private sortedFiles(): [string, FileDeclarations][] {
    return [...this.files].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  }

  /** The classes, interfaces, traits, enums and functions of every indexed file (spec S24, Q1). */
  symbolTable(): SymbolTable {
    return this.table();
  }

  /** The symbols of every file, in path order, so the first of two classes with one name is the same on every read. */
  private table(): SymbolTable {
    this.symbols ??= symbolsOf(this.sortedFiles());
    return this.symbols;
  }
}

function sorted(paths: Iterable<string>): string[] {
  return [...new Set(paths)].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
}

/** Whether [ancestor] is a parent of [cls] at any depth, as the index resolves the names. */
function extendsClass(cls: DeclaredClass, ancestor: DeclaredClass, table: SymbolTable): boolean {
  const seen = new Set<DeclaredClass>();
  for (let parent = cls.parent === undefined ? undefined : table.classOf(cls.parent); parent !== undefined && !seen.has(parent); ) {
    if (parent === ancestor) {
      return true;
    }
    seen.add(parent);
    parent = parent.parent === undefined ? undefined : table.classOf(parent.parent);
  }
  return false;
}
