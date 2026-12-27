import type { Node, Parser } from 'web-tree-sitter';
import { resolveClassName, stringAt } from './attributeCaret';
import { reflectionMethodsOf, type ClassMethod } from './hierarchy';
import { argumentAt, argumentsOf, stringLiteral } from './phpValues';
import type { SymbolTable } from './symbols';

/** Testo's `#[Covers]`: `new Covers(string $classOrFunction, ?string $method = null)`. */
const COVERS = '\\testo\\codecov\\covers';

/**
 * A method to offer or go to: its name as declared, and the file and zero-based line and column of its name in the class
 * or trait that declares it.
 */
export interface AttributeMethod {
  readonly name: string;
  readonly file: string;
  readonly line: number;
  readonly column: number;
}

/** The methods a method string at a caret may name, and the offsets of the string content a picked name replaces. */
export interface MethodsAtCaret {
  readonly methods: readonly AttributeMethod[];
  /** The string content as written. */
  readonly typed: string;
  readonly replace: { readonly start: number; readonly end: number };
}

/**
 * The methods to offer at [offset] of [source] (spec S24, criteria 1, 3): inside the method string of `#[Covers(X::class,
 * '…')]`, those X has in [symbols], declared, from traits, inherited or from its interfaces, once each, sorted by name.
 * Undefined anywhere else, and when the class argument is not `<name>::class` or [symbols] lacks X.
 */
export function attributeMethodsAt(source: string, offset: number, parser: Parser, symbols: SymbolTable): MethodsAtCaret | undefined {
  const tree = parser.parse(source);
  if (tree === null) {
    return undefined;
  }
  try {
    const literal = stringAt(tree.rootNode, offset);
    const owner = literal === undefined ? undefined : coveredClass(literal, tree.rootNode, offset);
    const cls = owner === undefined ? undefined : symbols.classOf(owner);
    if (literal === undefined || cls === undefined) {
      return undefined;
    }
    const methods = reflectionMethodsOf(cls, symbols)
      .flatMap((entry) => located(entry, symbols))
      .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
    return { methods, typed: stringLiteral(literal) ?? '', replace: { start: literal.startIndex + 1, end: literal.endIndex - 1 } };
  } finally {
    tree.delete();
  }
}

/** The method the string at [offset] names, as {@link attributeMethodsAt} finds it; PHP method names ignore case (criterion 2). */
export function methodDefinitionAt(source: string, offset: number, parser: Parser, symbols: SymbolTable): AttributeMethod | undefined {
  const found = attributeMethodsAt(source, offset, parser, symbols);
  const typed = found?.typed.toLowerCase();
  return found?.methods.find((method) => method.name.toLowerCase() === typed);
}

function located(entry: ClassMethod, symbols: SymbolTable): AttributeMethod[] {
  const file = symbols.fileOf(entry.declaredBy);
  return file === undefined ? [] : [{ name: entry.method.name, file, line: entry.method.line, column: entry.method.column }];
}

/** The class X of `#[Covers(X::class, '…')]` when [literal] is its method argument, fully qualified. */
function coveredClass(literal: Node, root: Node, offset: number): string | undefined {
  const argument = literal.parent;
  const attribute = argument?.type === 'argument' ? argument.parent?.parent : undefined;
  if (attribute?.type !== 'attribute' || attributeName(attribute, root, offset) !== COVERS) {
    return undefined;
  }
  const args = argumentsOf(attribute);
  if (argumentAt(args, 1, 'method')?.id !== literal.id) {
    return undefined;
  }
  return classConstant(argumentAt(args, 0, 'classOrFunction'), root, offset);
}

/** The fully qualified, lower-case class name of [attribute]. */
function attributeName(attribute: Node, root: Node, offset: number): string | undefined {
  const name = attribute.namedChildren.find((child) => child.type === 'name' || child.type === 'qualified_name');
  return name === undefined ? undefined : resolveClassName(name.text, root, offset).toLowerCase();
}

/** The class `X` of the expression `X::class`, fully qualified; `self`, `static` and `parent` name none here. */
function classConstant(value: Node | undefined, root: Node, offset: number): string | undefined {
  if (value?.type !== 'class_constant_access_expression') {
    return undefined;
  }
  const [scope, constant] = value.namedChildren;
  const named = scope !== undefined && ['name', 'qualified_name', 'relative_name'].includes(scope.type);
  if (!named || constant?.text.toLowerCase() !== 'class' || ['self', 'static', 'parent'].includes(scope.text.toLowerCase())) {
    return undefined;
  }
  return resolveClassName(scope.text, root, offset);
}
