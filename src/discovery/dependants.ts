import type { DeclaredCallable, FileDeclarations } from './declarations';

/**
 * The files whose tests may change with [path] (spec S2, criterion 27): those that name a class or function of it, as
 * a parent, interface, trait or provider, at any depth; and the files of its parents at any depth, since an abstract
 * parent lists the subclasses its tests run in. [path] itself is left out.
 */
export function relatedFiles(files: ReadonlyMap<string, FileDeclarations>, path: string, names: NameIndex): Set<string> {
  const { declaring, referencing } = names;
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
  follow(path, (declarations) => declaredNames(declarations).flatMap((name) => [...(referencing.get(name) ?? [])]));
  const ancestors = new Set<string>();
  const up = (declarations: FileDeclarations): string[] =>
    declarations.classes.flatMap((cls) => (cls.parent === undefined ? [] : [...(declaring.get(cls.parent.toLowerCase()) ?? [])]));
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

/**
 * For each lower-case class or function name, the files that declare it and the files that reference it. Kept up to
 * date file by file, so finding the dependants of an edit costs no scan of every file (#542).
 */
export class NameIndex {
  private readonly declared = new Map<string, Set<string>>();
  private readonly referenced = new Map<string, Set<string>>();

  get declaring(): ReadonlyMap<string, ReadonlySet<string>> {
    return this.declared;
  }

  get referencing(): ReadonlyMap<string, ReadonlySet<string>> {
    return this.referenced;
  }

  add(path: string, declarations: FileDeclarations): void {
    addAll(this.declared, declaredNames(declarations), path);
    addAll(this.referenced, referencedNames(declarations), path);
  }

  /** Forgets [path]; [declarations] must be those {@link add} was given for it. */
  delete(path: string, declarations: FileDeclarations): void {
    deleteAll(this.declared, declaredNames(declarations), path);
    deleteAll(this.referenced, referencedNames(declarations), path);
  }
}

function addAll(byName: Map<string, Set<string>>, names: readonly string[], path: string): void {
  for (const name of names) {
    const files = byName.get(name);
    if (files === undefined) {
      byName.set(name, new Set([path]));
    } else {
      files.add(path);
    }
  }
}

function deleteAll(byName: Map<string, Set<string>>, names: readonly string[], path: string): void {
  for (const name of names) {
    const files = byName.get(name);
    files?.delete(path);
    if (files?.size === 0) {
      byName.delete(name);
    }
  }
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
