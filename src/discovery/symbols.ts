import type { DeclaredClass, DeclaredFunction, FileDeclarations } from './declarations';

/** Classes, interfaces, traits and functions by fully qualified name; PHP compares these names case-insensitively. */
export interface SymbolTable {
  classOf(fqn: string): DeclaredClass | undefined;
  functionOf(fqn: string): DeclaredFunction | undefined;
}

/** The symbols of [files]; of two declarations with one name, the first counts. */
export function symbolsOf(files: readonly FileDeclarations[]): SymbolTable {
  const classes = new Map<string, DeclaredClass>();
  const functions = new Map<string, DeclaredFunction>();
  for (const file of files) {
    for (const cls of file.classes) {
      const key = cls.fqn.toLowerCase();
      if (!classes.has(key)) {
        classes.set(key, cls);
      }
    }
    for (const fn of file.functions) {
      const key = fn.fqn.toLowerCase();
      if (!functions.has(key)) {
        functions.set(key, fn);
      }
    }
  }
  return {
    classOf: (fqn) => classes.get(fqn.toLowerCase()),
    functionOf: (fqn) => functions.get(fqn.toLowerCase()),
  };
}
