/** Testo's attribute classes, fully qualified. */
export const TestoAttributes = {
  test: '\\Testo\\Test',
  testInline: '\\Testo\\Inline\\TestInline',
  bench: '\\Testo\\Bench',
  group: '\\Testo\\Filter\\Group',
  dataProvider: '\\Testo\\Data\\DataProvider',
  dataSet: '\\Testo\\Data\\DataSet',
  rectorTestFixtures: '\\Testo\\Bridge\\Rector\\Testing\\TestRectorFixtures',
} as const;

/** The attributes that implement `DataProviderAttribute`; Testo numbers a test's providers among these. */
export const DATA_ATTRIBUTES: readonly string[] = [
  TestoAttributes.dataProvider,
  TestoAttributes.dataSet,
  '\\Testo\\Data\\DataUnion',
  '\\Testo\\Data\\DataCross',
  '\\Testo\\Data\\DataZip',
];

/** The attributes that implement `LifecycleAttribute`: the lifecycle plugin takes such methods out of the tests. */
const LIFECYCLE_ATTRIBUTES: readonly string[] = ['BeforeTest', 'AfterTest', 'BeforeClass', 'AfterClass'].map(
  (name) => `\\Testo\\Lifecycle\\${name}`,
);

/** The options of `NamingConventionPlugin` for the suite a file is in. */
export interface NamingConvention {
  readonly caseSuffix: string;
  readonly testPrefix: string;
  readonly allowPrivate: boolean;
}

/** The plugins outside Testo's defaults that the suite of a file turns on. */
export interface DiscoveryRules {
  /** Set while `NamingConventionPlugin` is on. */
  readonly convention?: NamingConvention;
  /** Whether `RectorTestingPlugin` is on. */
  readonly rectorFixtures?: boolean;
}

/** The Testo test types a declaration is a test of, in this order. */
export type TestKind = 'test' | 'inline' | 'bench';

/** What a class or a function carries before its keyword: resolved attribute names and lower-case modifiers. */
export interface Declaration {
  readonly name: string;
  readonly attributes: readonly string[];
  readonly modifiers: ReadonlySet<string>;
}

export interface MethodDeclaration extends Declaration {
  /** The declared return type in lower case; undefined when none is declared. */
  readonly returnType?: string;
}

export function has(declaration: Pick<Declaration, 'attributes'>, name: string): boolean {
  return declaration.attributes.some((attribute) => attribute.toLowerCase() === name.toLowerCase());
}

function isPublic(declaration: Declaration): boolean {
  return !declaration.modifiers.has('protected') && !declaration.modifiers.has('private');
}

function kindsBy(declaration: Declaration, isTest: boolean): TestKind[] {
  const kinds: TestKind[] = [];
  if (isTest) {
    kinds.push('test');
  }
  if (has(declaration, TestoAttributes.testInline)) {
    kinds.push('inline');
  }
  if (has(declaration, TestoAttributes.bench)) {
    kinds.push('bench');
  }
  return kinds;
}

/** Whether [name] follows the convention: the prefix and then a character that is not a lower-case letter. */
function matchesPrefix(name: string, convention: NamingConvention): boolean {
  const prefix = convention.testPrefix.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return convention.testPrefix === '' || new RegExp(`^${prefix}[^a-z]`).test(name);
}

/**
 * The kinds a method is a test of under Testo's locators: `test` for a `#[Test]` method, a public `void` or `never`
 * method of a class-level `#[Test]` class, or a method the naming convention takes; `inline` and `bench` for their
 * attributes. None for a method of an abstract class or a lifecycle hook.
 */
export function kindsOfMethod(method: MethodDeclaration, owner: Declaration, rules: DiscoveryRules): TestKind[] {
  if (owner.modifiers.has('abstract') || LIFECYCLE_ATTRIBUTES.some((name) => has(method, name))) {
    return [];
  }
  const classLevel =
    has(owner, TestoAttributes.test) && isPublic(method) && ['void', 'never'].includes(method.returnType ?? '');
  const { convention } = rules;
  const byConvention =
    convention !== undefined &&
    owner.name.endsWith(convention.caseSuffix) &&
    (convention.allowPrivate || isPublic(method)) &&
    matchesPrefix(method.name, convention);
  return kindsBy(method, classLevel || byConvention || has(method, TestoAttributes.test));
}

/** The kinds a free function is a test of: `#[Test]` or the convention's prefix, `#[TestInline]`, `#[Bench]`. */
export function kindsOfFunction(fn: Declaration, rules: DiscoveryRules): TestKind[] {
  if (LIFECYCLE_ATTRIBUTES.some((name) => has(fn, name))) {
    return [];
  }
  const byConvention = rules.convention !== undefined && matchesPrefix(fn.name, rules.convention);
  return kindsBy(fn, byConvention || has(fn, TestoAttributes.test));
}

/** Whether a class is a Rector case: concrete, `#[TestRectorFixtures]`, under `RectorTestingPlugin`. */
export function isRectorCase(cls: Declaration, rules: DiscoveryRules): boolean {
  return rules.rectorFixtures === true && !cls.modifiers.has('abstract') && has(cls, TestoAttributes.rectorTestFixtures);
}
