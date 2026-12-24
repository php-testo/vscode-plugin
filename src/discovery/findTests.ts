import type { Parser } from 'web-tree-sitter';
import type { DataSetSource } from './dataSets';
import {
  readDeclarations,
  type DeclaredAttribute,
  type DeclaredCallable,
  type DeclaredClass,
  type FileDeclarations,
  type ProviderRef,
} from './declarations';
import { classAttributes, methodAttributes, methodOf, methodsOf, type ClassMethod } from './hierarchy';
import { symbolsOf, type SymbolTable } from './symbols';
import { testChildren, type FoundChild } from './testChildren';
import { isRectorCase, kindsOfFunction, kindsOfMethod, type Declaration, type DiscoveryRules, type MethodDeclaration, type TestKind } from './testoRules';

export type { FoundChild } from './testChildren';
export type { DiscoveryRules, NamingConvention } from './testoRules';

/** A declaration found in a file, with zero-based lines of its name and of the end of its body. */
export interface FoundDeclaration {
  readonly name: string;
  readonly line: number;
  readonly endLine: number;
}

/** A method or function Testo runs, with its `#[Group]` names and the items under it. */
export interface FoundTest extends FoundDeclaration {
  readonly tags: readonly string[];
  /** The kinds it is a test of (S2 criterion 5). */
  readonly kinds: readonly TestKind[];
  readonly children: readonly FoundChild[];
  /** The file that declares it, when it is not the file of its class: an inherited method or one of a trait. */
  readonly declaredIn?: string;
  /** For a method of an abstract class: the concrete subclasses it is a test in, where Testo runs it. */
  readonly runsIn?: readonly TestCopy[];
}

/** A concrete class a test of an abstract class runs in. */
export interface TestCopy {
  /** The file that declares the class. */
  readonly path: string;
  /** Fully qualified, with the leading backslash. */
  readonly fqn: string;
}

export interface FoundClass extends FoundDeclaration {
  /** Fully qualified, with the leading backslash. */
  readonly fqn: string;
  readonly methods: readonly FoundTest[];
  /** The `--type` the class runs with when it is a case of its own: `rector-fixture`. */
  readonly runType?: string;
  /** Set for an abstract class: Testo runs its tests only in its subclasses. */
  readonly abstract?: true;
}

export interface FoundFunction extends FoundTest {
  /** Fully qualified, with the leading backslash. */
  readonly fqn: string;
}

/** The Testo tests one PHP file declares, in source order. */
export interface FoundTests {
  readonly classes: readonly FoundClass[];
  readonly functions: readonly FoundFunction[];
}

/**
 * Finds the Testo tests of a PHP file under Testo's rules (spec S2, criteria 1-12), without loading other files: a
 * class is followed only to the parents, traits and interfaces the same file declares.
 */
export function findTests(source: string, parser: Parser, rules: DiscoveryRules = {}): FoundTests {
  const file = readDeclarations(source, parser);
  return testsOf(file, symbolsOf([['', file]]), rules);
}

/**
 * The tests of the classes and functions [file] declares, with parents, traits, interfaces and providers looked up in
 * [symbols] (spec S2, criteria 19-21, 25).
 */
export function testsOf(
  file: FileDeclarations,
  symbols: SymbolTable,
  rules: DiscoveryRules,
  subclassesOf: (cls: DeclaredClass) => readonly Subclass[] = () => [],
): FoundTests {
  const classes = file.classes.flatMap((cls) => {
    let found: FoundClass | undefined;
    if (cls.kind === 'class') {
      found = cls.modifiers.has('abstract') ? abstractTests(cls, subclassesOf(cls), symbols) : classTests(cls, symbols, rules);
    }
    return found === undefined ? [] : [found];
  });
  const functions = file.functions.flatMap((fn) => {
    const kinds = fn.broken ? [] : kindsOfFunction(declarationOf(fn, fn.attributes), rules);
    const where = { file: symbols.fileOf(fn), attributes: fn.attributes, owner: undefined };
    return kinds.length === 0 ? [] : [{ ...test(fn, kinds, [], symbols, where), fqn: fn.fqn }];
  });
  return { classes, functions };
}

function classTests(cls: DeclaredClass, symbols: SymbolTable, rules: DiscoveryRules): FoundClass | undefined {
  const header = { name: cls.name, fqn: cls.fqn, line: cls.line, endLine: cls.endLine };
  if (isRectorCase(declarationOf(cls, cls.attributes), rules)) {
    return { ...header, methods: [], runType: 'rector-fixture' };
  }
  const inherited = classAttributes(cls, symbols);
  const declaration = declarationOf(cls, inherited);
  const classTags = inherited.flatMap((attribute) => attribute.groups);
  const classFile = symbols.fileOf(cls);
  const methods = methodsOf(cls, symbols).flatMap((entry) => {
    const kinds = methodKinds(cls, declaration, entry, symbols, rules);
    if (kinds.length === 0) {
      return [];
    }
    const file = symbols.fileOf(entry.declaredBy);
    const attributes = methodAttributes(cls, entry, symbols);
    const found = test(entry.method, kinds, classTags, symbols, { file, attributes, owner: cls });
    return [file === undefined || file === classFile ? found : { ...found, declaredIn: file }];
  });
  return methods.length > 0 ? { ...header, methods } : undefined;
}

/** The kinds a method of [cls] is a test of, with the attributes of its prototypes and of [owner]'s ancestors. */
function methodKinds(cls: DeclaredClass, owner: Declaration, entry: ClassMethod, symbols: SymbolTable, rules: DiscoveryRules): TestKind[] {
  const attributes = methodAttributes(cls, entry, symbols);
  return entry.method.broken ? [] : kindsOfMethod(methodDeclarationOf(entry.method, attributes), owner, rules);
}

/** A concrete class under an abstract one, with the rules of its file. */
export interface Subclass {
  readonly cls: DeclaredClass;
  readonly rules: DiscoveryRules;
}

/**
 * An abstract class with the methods that are tests in at least one of [subclasses], each with the subclasses it runs
 * in (spec S2, criterion 23); its kinds are those of the first subclass and its tags those of all its copies. Its data
 * sets are left to the copies: each subclass may give other ones.
 */
function abstractTests(cls: DeclaredClass, subclasses: readonly Subclass[], symbols: SymbolTable): FoundClass | undefined {
  const copies = new Map<string, { kinds: readonly TestKind[]; runsIn: TestCopy[]; tags: Set<string> }>();
  for (const sub of subclasses) {
    const path = symbols.fileOf(sub.cls);
    if (path === undefined) {
      continue;
    }
    const subAttributes = classAttributes(sub.cls, symbols);
    const owner = declarationOf(sub.cls, subAttributes);
    const subTags = subAttributes.flatMap((attribute) => attribute.groups);
    for (const entry of methodsOf(sub.cls, symbols)) {
      const kinds = methodKinds(sub.cls, owner, entry, symbols, sub.rules);
      if (kinds.length === 0) {
        continue;
      }
      const key = entry.method.name.toLowerCase();
      const known = copies.get(key) ?? { kinds, runsIn: [], tags: new Set<string>() };
      known.runsIn.push({ path, fqn: sub.cls.fqn });
      for (const tag of [...methodAttributes(sub.cls, entry, symbols).flatMap((attribute) => attribute.groups), ...subTags]) {
        known.tags.add(tag);
      }
      copies.set(key, known);
    }
  }
  const classFile = symbols.fileOf(cls);
  const methods = methodsOf(cls, symbols).flatMap((entry) => {
    const copy = copies.get(entry.method.name.toLowerCase());
    if (copy === undefined) {
      return [];
    }
    const file = symbols.fileOf(entry.declaredBy);
    const attributes = methodAttributes(cls, entry, symbols);
    const own = test(entry.method, copy.kinds, [], symbols, { file, attributes, owner: cls });
    const children = own.children.flatMap((child) => (child.coordinates === undefined ? [{ ...child, children: [] }] : []));
    const found = { ...own, tags: [...copy.tags], children, runsIn: copy.runsIn };
    return [file === undefined || file === classFile ? found : { ...found, declaredIn: file }];
  });
  return methods.length > 0 ? { name: cls.name, fqn: cls.fqn, line: cls.line, endLine: cls.endLine, methods, abstract: true } : undefined;
}

/** Where a test is read: the file declaring it, its attributes with its prototypes', and the class it runs in. */
interface TestPlace {
  readonly file: string | undefined;
  readonly attributes: readonly DeclaredAttribute[];
  readonly owner: DeclaredClass | undefined;
}

/** A method of the class `place.owner`, or a free function when it is undefined. */
function test(
  callable: DeclaredCallable,
  kinds: readonly TestKind[],
  ownerTags: readonly string[],
  symbols: SymbolTable,
  place: TestPlace,
): FoundTest {
  const { name, line, endLine } = callable;
  const children = testChildren({
    line,
    endLine,
    kinds,
    // Testo reads the data attributes of the method itself, not of its prototypes.
    attributes: callable.attributes,
    dataSetsOf: (attribute) => providerDataSets(attribute, place, symbols),
  });
  const tags = [...new Set([...place.attributes.flatMap((attribute) => attribute.groups), ...ownerTags])];
  return { name, line, endLine, tags, kinds, children };
}

/**
 * The data sets of a `#[DataProvider]` (spec S2, criterion 6): `'name'` is a method of the class the test runs in,
 * declared or inherited, static or not, else a function; `[X::class, 'name']` is a static method of X. A provider in
 * another file than the test puts its data sets at the attribute.
 */
function providerDataSets(attribute: DeclaredAttribute, place: TestPlace, symbols: SymbolTable): readonly DataSetSource[] | undefined {
  const found = providerOf(attribute.provider, place.owner, symbols);
  if (found?.provider.dataSets === undefined) {
    return undefined;
  }
  const { line, endLine } = attribute;
  return found.file === place.file ? found.provider.dataSets : found.provider.dataSets.map(({ key }) => (key === undefined ? { line, endLine } : { line, endLine, key }));
}

function providerOf(
  provider: ProviderRef | undefined,
  owner: DeclaredClass | undefined,
  symbols: SymbolTable,
): { provider: DeclaredCallable; file: string | undefined } | undefined {
  if (provider === undefined) {
    return undefined;
  }
  if (provider.kind === 'name') {
    const method = owner === undefined ? undefined : methodOf(owner, provider.name, symbols);
    if (method !== undefined) {
      return { provider: method.method, file: symbols.fileOf(method.declaredBy) };
    }
    const fn = symbols.functionOf(`\\${provider.name.replace(/^\\/, '')}`);
    return fn === undefined ? undefined : { provider: fn, file: symbols.fileOf(fn) };
  }
  const cls = symbols.classOf(provider.owner);
  const method = cls === undefined ? undefined : methodOf(cls, provider.method, symbols);
  return method?.method.modifiers.has('static') === true ? { provider: method.method, file: symbols.fileOf(method.declaredBy) } : undefined;
}

function declarationOf(declared: DeclaredClass | DeclaredCallable, attributes: readonly DeclaredAttribute[]): Declaration {
  return { name: declared.name, attributes: attributes.map((attribute) => attribute.name), modifiers: declared.modifiers };
}

function methodDeclarationOf(method: DeclaredCallable, attributes: readonly DeclaredAttribute[]): MethodDeclaration {
  const declaration = declarationOf(method, attributes);
  return method.returnType === undefined ? declaration : { ...declaration, returnType: method.returnType };
}
