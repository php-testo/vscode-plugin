import type { DeclaredClass, DeclaredFunction, FileDeclarations } from './declarations';

/** Classes, interfaces, traits and functions by fully qualified name; PHP compares these names case-insensitively. */
export interface SymbolTable {
  classOf(fqn: string): DeclaredClass | undefined;
  functionOf(fqn: string): DeclaredFunction | undefined;
  /** The path of the file that declares [declaration]. */
  fileOf(declaration: DeclaredClass | DeclaredFunction): string | undefined;
}

/** The symbols of [files], by path; of two declarations with one name, the first counts. */
export function symbolsOf(files: Iterable<readonly [string, FileDeclarations]>): SymbolTable {
  const classes = new Map<string, DeclaredClass>();
  const functions = new Map<string, DeclaredFunction>();
  const paths = new Map<DeclaredClass | DeclaredFunction, string>();
  for (const [path, file] of files) {
    for (const cls of file.classes) {
      paths.set(cls, path);
      const key = cls.fqn.toLowerCase();
      if (!classes.has(key)) {
        classes.set(key, cls);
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
  };
}
