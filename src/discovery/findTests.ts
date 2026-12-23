import type { Parser } from 'web-tree-sitter';
import type { DataSetSource } from './dataSets';
import { readDeclarations, type DeclaredCallable, type DeclaredClass, type FileDeclarations, type ProviderRef } from './declarations';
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
  readonly children: readonly FoundChild[];
}

export interface FoundClass extends FoundDeclaration {
  /** Fully qualified, with the leading backslash. */
  readonly fqn: string;
  readonly methods: readonly FoundTest[];
  /** The `--type` the class runs with when it is a case of its own: `rector-fixture`. */
  readonly runType?: string;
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
 * class is never followed to its parents.
 */
export function findTests(source: string, parser: Parser, rules: DiscoveryRules = {}): FoundTests {
  const file = readDeclarations(source, parser);
  return testsOf(file, symbolsOf([file]), rules);
}

/** The tests of the classes and functions [file] declares, with providers looked up in [symbols]. */
export function testsOf(file: FileDeclarations, symbols: SymbolTable, rules: DiscoveryRules): FoundTests {
  const classes = file.classes.flatMap((cls) => {
    const found = cls.kind === 'class' ? classTests(cls, symbols, rules) : undefined;
    return found === undefined ? [] : [found];
  });
  const functions = file.functions.flatMap((fn) => {
    const kinds = fn.broken ? [] : kindsOfFunction(declarationOf(fn), rules);
    return kinds.length === 0 ? [] : [{ ...test(fn, kinds, [], symbols, undefined), fqn: fn.fqn }];
  });
  return { classes, functions };
}

function classTests(cls: DeclaredClass, symbols: SymbolTable, rules: DiscoveryRules): FoundClass | undefined {
  const declaration = declarationOf(cls);
  const header = { name: cls.name, fqn: cls.fqn, line: cls.line, endLine: cls.endLine };
  if (isRectorCase(declaration, rules)) {
    return { ...header, methods: [], runType: 'rector-fixture' };
  }
  const classTags = cls.attributes.flatMap((attribute) => attribute.groups);
  const methods = cls.methods.flatMap((method) => {
    const kinds = method.broken ? [] : kindsOfMethod(methodDeclarationOf(method), declaration, rules);
    return kinds.length === 0 ? [] : [test(method, kinds, classTags, symbols, cls)];
  });
  return methods.length > 0 ? { ...header, methods } : undefined;
}

/** A method of the class [owner], or a free function when [owner] is undefined. */
function test(
  callable: DeclaredCallable,
  kinds: readonly TestKind[],
  ownerTags: readonly string[],
  symbols: SymbolTable,
  owner: DeclaredClass | undefined,
): FoundTest {
  const { name, line, endLine, attributes } = callable;
  const children = testChildren({
    line,
    endLine,
    kinds,
    attributes,
    dataSetsOf: (provider) => providerOf(provider, owner, symbols),
  });
  const tags = [...new Set([...attributes.flatMap((attribute) => attribute.groups), ...ownerTags])];
  return { name, line, endLine, tags, children };
}

/**
 * The data sets of a provider (spec S2, criterion 6): `'name'` is a method of [owner], static or not, else a
 * function; `[X::class, 'name']` is a static method of X.
 */
function providerOf(provider: ProviderRef, owner: DeclaredClass | undefined, symbols: SymbolTable): readonly DataSetSource[] | undefined {
  if (provider.kind === 'name') {
    const method = owner === undefined ? undefined : methodOf(owner, provider.name);
    return (method ?? symbols.functionOf(`\\${provider.name.replace(/^\\/, '')}`))?.dataSets;
  }
  const cls = symbols.classOf(provider.owner);
  const method = cls === undefined ? undefined : methodOf(cls, provider.method);
  return method?.modifiers.has('static') === true ? method.dataSets : undefined;
}

function methodOf(cls: DeclaredClass, name: string): DeclaredCallable | undefined {
  return cls.methods.find((method) => method.name.toLowerCase() === name.toLowerCase());
}

function declarationOf(declared: DeclaredClass | DeclaredCallable): Declaration {
  return { name: declared.name, attributes: declared.attributes.map((attribute) => attribute.name), modifiers: declared.modifiers };
}

function methodDeclarationOf(method: DeclaredCallable): MethodDeclaration {
  const declaration = declarationOf(method);
  return method.returnType === undefined ? declaration : { ...declaration, returnType: method.returnType };
}
