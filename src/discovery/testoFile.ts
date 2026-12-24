import { basename, extname } from 'node:path';
import type { Node, Parser } from 'web-tree-sitter';
import { readDeclarations, type DeclaredCallable, type DeclaredClass, type FileDeclarations } from './declarations';
import { has, kindsOfFunction, kindsOfMethod, TestoAttributes, type Declaration, type DiscoveryRules } from './testoRules';

/** A class name Testo's convention makes a test case: `…Test` or `…TestBase` (`K:mixin.kt:19`). */
export function isTestoClassName(name: string): boolean {
  return name.endsWith('Test') || name.endsWith('TestBase');
}

/**
 * A Testo class, abstract or not (spec S8, assumption 2): by its name; by `#[Test]`, `#[TestInline]` or
 * `#[TestRectorFixtures]`; or because one of its own methods is a test or a bench by Testo's method rules.
 */
export function isTestoClass(cls: DeclaredClass, rules: DiscoveryRules = {}): boolean {
  if (cls.kind !== 'class') {
    return false;
  }
  const owner = declaration(cls);
  const marks = [TestoAttributes.test, TestoAttributes.testInline, TestoAttributes.rectorTestFixtures];
  if (isTestoClassName(cls.name) || marks.some((name) => has(owner, name))) {
    return true;
  }
  // An abstract base counts too, so its methods are judged as if the class were concrete.
  const concrete = { ...owner, modifiers: new Set([...owner.modifiers].filter((modifier) => modifier !== 'abstract')) };
  return cls.methods.some((method) => kindsOfMethod({ ...declaration(method), ...returnType(method) }, concrete, rules).length > 0);
}

/** A Testo file: it holds a Testo class or function, or its name without extension follows the class name rule. */
export function isTestoFile(path: string, declarations: FileDeclarations, rules: DiscoveryRules = {}): boolean {
  return (
    isTestoClassName(basename(path, extname(path))) ||
    declarations.classes.some((cls) => isTestoClass(cls, rules)) ||
    declarations.functions.some((fn) => kindsOfFunction(declaration(fn), rules).length > 0)
  );
}

/**
 * Whether [offset] lies directly in the body of a class of a Testo file, a comment or a half-typed word there
 * included, and not in a member, a string or a value (spec S8, criteria 2, 3; `K:TestoContext.kt:20-25`).
 */
export function inTestBody(path: string, source: string, offset: number, parser: Parser): boolean {
  if (!isTestoFile(path, readDeclarations(source, parser))) {
    return false;
  }
  const tree = parser.parse(source);
  if (tree === null) {
    return false;
  }
  try {
    // The character before the caret: the caret after a typed word belongs to that word.
    let node: Node | null = tree.rootNode.descendantForIndex(Math.max(0, offset - 1), offset);
    for (let child: Node | null = null; node !== null; child = node, node = node.parent) {
      if (node.type === 'declaration_list' && (node.parent?.type === 'class_declaration' || node.parent?.type === 'trait_declaration')) {
        const direct = child === null || !child.isNamed || child.type === 'comment' || child.type === 'ERROR';
        return direct && offset > node.startIndex && offset < node.endIndex;
      }
    }
    return false;
  } finally {
    tree.delete();
  }
}

function declaration(declared: DeclaredClass | DeclaredCallable): Declaration {
  return { name: declared.name, attributes: declared.attributes.map((attribute) => attribute.name), modifiers: declared.modifiers };
}

function returnType(method: DeclaredCallable): { returnType?: string } {
  return method.returnType === undefined ? {} : { returnType: method.returnType };
}
