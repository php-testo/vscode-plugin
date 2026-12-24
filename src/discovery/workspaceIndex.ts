import type { Parser } from 'web-tree-sitter';
import { readDeclarations, type DeclaredClass, type FileDeclarations } from './declarations';
import { testsOf, type FoundTests, type Subclass } from './findTests';
import { symbolsOf, type DuplicateClass, type SymbolTable } from './symbols';
import type { DiscoveryRules } from './testoRules';

/** The declarations of the workspace's PHP files, by path, and the tests they make. */
export class WorkspaceIndex {
  private readonly files = new Map<string, FileDeclarations>();
  private symbols: SymbolTable | undefined;
  /** The duplicates {@link newDuplicates} gave, by key, while they last. */
  private reported = new Set<string>();

  constructor(private readonly parser: Parser) {}

  /** Reads [path] again from [source]. */
  set(path: string, source: string): void {
    this.files.set(path, readDeclarations(source, this.parser));
    this.symbols = undefined;
  }

  /** Forgets [path]: a file deleted or left out of the scope. */
  delete(path: string): void {
    if (this.files.delete(path)) {
      this.symbols = undefined;
    }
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

  /** The symbols of every file, in path order, so the first of two classes with one name is the same on every read. */
  private table(): SymbolTable {
    this.symbols ??= symbolsOf(this.sortedFiles());
    return this.symbols;
  }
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
