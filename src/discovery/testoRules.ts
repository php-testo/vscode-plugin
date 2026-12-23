/** What a declaration carries before its keyword: resolved attribute names and lower-case modifiers. */
export interface Declaration {
  readonly attributes: readonly string[];
  readonly modifiers: ReadonlySet<string>;
}

export interface NamedDeclaration extends Declaration {
  readonly found: { readonly name: string };
}

/** Testo's attribute classes, as in the IDEA plugin's `TestoClasses`. */
export const TestoAttributes = {
  test: '\\Testo\\Test',
  testInline: '\\Testo\\Inline\\TestInline',
  bench: '\\Testo\\Bench',
  rectorTestFixtures: '\\Testo\\Bridge\\Rector\\Testing\\TestRectorFixtures',
} as const;

const TEST_ATTRIBUTES = [TestoAttributes.test, TestoAttributes.testInline];
const EXECUTABLE_ATTRIBUTES = [...TEST_ATTRIBUTES, TestoAttributes.bench];

function hasAny(declaration: Declaration, names: readonly string[]): boolean {
  return declaration.attributes.some((attribute) => names.some((name) => name.toLowerCase() === attribute.toLowerCase()));
}

function isPublic(declaration: Declaration): boolean {
  return !declaration.modifiers.has('protected') && !declaration.modifiers.has('private');
}

/**
 * A method is a test when it carries `#[Test]`, `#[TestInline]` or `#[Bench]`, when it is a public `test*` method, or
 * when it is a public instance method of a class marked `#[Test]` (not abstract, not magic).
 */
export function isTestMethod(method: NamedDeclaration, owner: Declaration): boolean {
  if (hasAny(method, EXECUTABLE_ATTRIBUTES)) {
    return true;
  }
  if (!isPublic(method)) {
    return false;
  }
  if (method.found.name.startsWith('test')) {
    return true;
  }
  return (
    hasAny(owner, [TestoAttributes.test]) &&
    !method.modifiers.has('abstract') &&
    !method.modifiers.has('static') &&
    !method.found.name.startsWith('__')
  );
}

/** A free function is a test when it carries `#[Test]` or `#[TestInline]`. */
export function isTestFunction(fn: Declaration): boolean {
  return hasAny(fn, TEST_ATTRIBUTES);
}

/**
 * A class goes into the tree when it is concrete and is named `*Test` or `*TestBase`, has test methods, carries
 * `#[Test]` or `#[TestInline]`, or is a case of its own (`#[TestRectorFixtures]`). An abstract class is left out: Testo
 * runs only its concrete descendants, and finding those needs the other files.
 */
export function isTestClass(cls: NamedDeclaration, testMethodCount: number): boolean {
  if (cls.modifiers.has('abstract')) {
    return false;
  }
  return (
    /(Test|TestBase)$/.test(cls.found.name) ||
    testMethodCount > 0 ||
    hasAny(cls, [...TEST_ATTRIBUTES, TestoAttributes.rectorTestFixtures])
  );
}
