import type { Parser } from 'web-tree-sitter';
import { readDeclarations, type FileDeclarations } from './declarations';
import { testsOf, type FoundTests } from './findTests';
import { symbolsOf, type SymbolTable } from './symbols';
import type { DiscoveryRules } from './testoRules';

/** The declarations of the workspace's PHP files, by path, and the tests they make. */
export class WorkspaceIndex {
  private readonly files = new Map<string, FileDeclarations>();
  private symbols: SymbolTable | undefined;

  constructor(private readonly parser: Parser) {}

  /** Reads [path] again from [source]. */
  set(path: string, source: string): void {
    this.files.set(path, readDeclarations(source, this.parser));
    this.symbols = undefined;
  }

  /** The tests of [path]; [rulesFor] gives the rules of a file, undefined outside every suite. */
  testsOf(path: string, rulesFor: (path: string) => DiscoveryRules | undefined): FoundTests {
    const file = this.files.get(path);
    const rules = rulesFor(path);
    return file === undefined || rules === undefined ? { classes: [], functions: [] } : testsOf(file, this.table(), rules);
  }

  /** The symbols of every file, in path order, so the first of two classes with one name is the same on every read. */
  private table(): SymbolTable {
    this.symbols ??= symbolsOf([...this.files].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));
    return this.symbols;
  }
}
