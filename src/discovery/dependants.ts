import type { DeclaredCallable, FileDeclarations } from './declarations';

/**
 * The files whose tests may change with [path] (spec S2, criterion 27): those that name a class or function of it, as
 * a parent, interface, trait or provider, at any depth; and the files of its parents at any depth, since an abstract
 * parent lists the subclasses its tests run in. [path] itself is left out.
 */
export function relatedFiles(files: ReadonlyMap<string, FileDeclarations>, path: string): Set<string> {
  const declaring = filesByName(files, declaredNames);
  const referencing = filesByName(files, referencedNames);
  const related = new Set<string>();
  const follow = (start: string, next: (file: FileDeclarations) => string[]): void => {
    const queue = [start];
    for (let file = queue.shift(); file !== undefined; file = queue.shift()) {
      const declarations = files.get(file);
      for (const other of declarations === undefined ? [] : next(declarations)) {
        if (other !== path && !related.has(other)) {
          related.add(other);
          queue.push(other);
        }
      }
    }
  };
  follow(path, (declarations) => declaredNames(declarations).flatMap((name) => referencing.get(name) ?? []));
  const ancestors = new Set<string>();
  const up = (declarations: FileDeclarations): string[] =>
    declarations.classes.flatMap((cls) => (cls.parent === undefined ? [] : (declaring.get(cls.parent.toLowerCase()) ?? [])));
  const queue = up(files.get(path) ?? { classes: [], functions: [] });
  for (let file = queue.shift(); file !== undefined; file = queue.shift()) {
    if (file !== path && !ancestors.has(file)) {
      ancestors.add(file);
      related.add(file);
      queue.push(...up(files.get(file) ?? { classes: [], functions: [] }));
    }
  }
  return related;
}

/** For each name [namesOf] gives, the files that give it; built once per call, so a walk costs no rescan. */
function filesByName(files: ReadonlyMap<string, FileDeclarations>, namesOf: (declarations: FileDeclarations) => string[]): Map<string, string[]> {
  const byName = new Map<string, string[]>();
  for (const [file, declarations] of files) {
    for (const name of new Set(namesOf(declarations))) {
      const known = byName.get(name);
      if (known === undefined) {
        byName.set(name, [file]);
      } else {
        known.push(file);
      }
    }
  }
  return byName;
}

function declaredNames(declarations: FileDeclarations): string[] {
  return [...declarations.classes, ...declarations.functions].map((declared) => declared.fqn.toLowerCase());
}

/** The class and function names a file's declarations use: parents, interfaces, traits and providers. */
function referencedNames(declarations: FileDeclarations): string[] {
  const callables: DeclaredCallable[] = [...declarations.functions, ...declarations.classes.flatMap((cls) => cls.methods)];
  const providers = callables.flatMap((callable) =>
    callable.attributes.flatMap(({ provider }) => {
      if (provider === undefined) {
        return [];
      }
      return provider.kind === 'static' ? [provider.owner] : [`\\${provider.name.replace(/^\\/, '')}`];
    }),
  );
  const hierarchy = declarations.classes.flatMap((cls) => [...(cls.parent === undefined ? [] : [cls.parent]), ...cls.interfaces, ...cls.traits]);
  return [...hierarchy, ...providers].map((name) => name.toLowerCase());
}
