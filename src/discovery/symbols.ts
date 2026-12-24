import type { DeclaredClass, DeclaredFunction, FileDeclarations } from './declarations';

/** Classes, interfaces, traits and functions by fully qualified name; PHP compares these names case-insensitively. */
export interface SymbolTable {
  classOf(fqn: string): DeclaredClass | undefined;
  functionOf(fqn: string): DeclaredFunction | undefined;
  /** The path of the file that declares [declaration]. */
  fileOf(declaration: DeclaredClass | DeclaredFunction): string | undefined;
  /** The classes, interfaces and traits declared again in a later file, which the table ignores. */
  readonly duplicates: readonly DuplicateClass[];
}

/** A class name declared in two files: [first] counts, [other] is ignored. */
export interface DuplicateClass {
  readonly fqn: string;
  readonly first: string;
  readonly other: string;
}

/** The symbols of [files], by path; of two declarations with one name, the first counts. */
export function symbolsOf(files: Iterable<readonly [string, FileDeclarations]>): SymbolTable {
  const classes = new Map<string, DeclaredClass>();
  const functions = new Map<string, DeclaredFunction>();
  const paths = new Map<DeclaredClass | DeclaredFunction, string>();
  const duplicates: DuplicateClass[] = [];
  for (const [path, file] of files) {
    for (const cls of file.classes) {
      paths.set(cls, path);
      const key = cls.fqn.toLowerCase();
      const first = classes.get(key);
      if (first === undefined) {
        classes.set(key, cls);
      } else {
        duplicates.push({ fqn: first.fqn, first: paths.get(first) ?? '', other: path });
      }
    }
    for (const fn of file.functions) {
      paths.set(fn, path);
      const key = fn.fqn.toLowerCase();
      if (!functions.has(key)) {
        functions.set(key, fn);
      }
    }
  }
  return {
    classOf: (fqn) => classes.get(fqn.toLowerCase()),
    functionOf: (fqn) => functions.get(fqn.toLowerCase()),
    fileOf: (declaration) => paths.get(declaration),
    duplicates,
  };
}
