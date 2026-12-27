import type { Node, Parser } from 'web-tree-sitter';
import { resolveClassName, stringAt } from './attributeCaret';
import { methodsOf, reflectionMethodsOf, type ClassMethod } from './hierarchy';
import { argumentAt, argumentsOf, stringLiteral } from './phpValues';
import type { DeclaredClass } from './declarations';
import type { SymbolTable } from './symbols';

/** Testo's `#[Covers]`: `new Covers(string $classOrFunction, ?string $method = null)`. */
const COVERS = '\\testo\\codecov\\covers';

/** Testo's `DataProvider`: `new DataProvider(callable|string $provider)`. */
const DATA_PROVIDER = '\\testo\\data\\dataprovider';

/** The attributes that take `new DataProvider(…)` among their arguments. */
const COMBINATORS: ReadonlySet<string> = new Set(['\\testo\\data\\datacross', '\\testo\\data\\datazip', '\\testo\\data\\dataunion']);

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
 * The methods to offer at [offset] of [source], once each, sorted by name (spec S24, criteria 1, 3-5):
 * - inside the method string of `#[Covers(X::class, '…')]`, those X has in [symbols], declared, from traits, inherited
 *   or from its interfaces;
 * - inside the string of `DataProvider('…')` on a method, as the attribute or as `new DataProvider('…')` inside
 *   `#[DataCross]`, `#[DataZip]` or `#[DataUnion]`, nested ones included, the methods of the class that declares the
 *   test method, less the test method;
 * - inside the method string of `DataProvider([X::class, '…'])`, the public static methods of X that are not abstract,
 *   where `self` and `static` name the class that declares the test method.
 *
 * Undefined anywhere else, and when [symbols] lacks the class.
 */
export function attributeMethodsAt(source: string, offset: number, parser: Parser, symbols: SymbolTable): MethodsAtCaret | undefined {
  const tree = parser.parse(source);
  if (tree === null) {
    return undefined;
  }
  try {
    const root = tree.rootNode;
    const literal = stringAt(root, offset);
    const candidates =
      literal === undefined ? undefined : (coveredMethods(literal, root, offset, symbols) ?? providerMethods(literal, root, offset, symbols));
    if (literal === undefined || candidates === undefined) {
      return undefined;
    }
    const methods = candidates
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

/** The methods of X when [literal] is the method argument of `#[Covers(X::class, '…')]`. */
function coveredMethods(literal: Node, root: Node, offset: number, symbols: SymbolTable): ClassMethod[] | undefined {
  const owner = coveredClass(literal, root, offset);
  const cls = owner === undefined ? undefined : symbols.classOf(owner);
  return cls === undefined ? undefined : reflectionMethodsOf(cls, symbols);
}

/**
 * The methods a provider string may name when [literal] is the `DataProvider` argument or the method element of its
 * `[X::class, '…']`. Testo resolves a name on the class the test runs in, any visibility, so an abstract method of an
 * abstract test class may be a subclass's provider (`DataProviderInterceptor`); it takes an array only when it is
 * callable (`DataProvider::__construct`).
 */
function providerMethods(literal: Node, root: Node, offset: number, symbols: SymbolTable): ClassMethod[] | undefined {
  const element = literal.parent?.type === 'array_element_initializer' ? literal.parent : undefined;
  const value = element === undefined ? literal : element.parent;
  const testMethod = value === null ? undefined : providerTestMethod(value, root, offset);
  if (value === null || testMethod === undefined) {
    return undefined;
  }
  const declaring = declaringClass(testMethod, root, offset, symbols);
  if (element === undefined) {
    const own = testMethod.childForFieldName('name')?.text.toLowerCase();
    return declaring === undefined ? undefined : methodsOf(declaring, symbols).filter((entry) => entry.method.name.toLowerCase() !== own);
  }
  const [target, method] = value.namedChildren;
  if (value.namedChildren.length !== 2 || method?.id !== element.id || element.namedChildren.length !== 1) {
    return undefined;
  }
  const scope = target?.namedChildren.length === 1 ? target.namedChildren[0] : undefined;
  const named = classConstant(scope, root, offset);
  const owner = named === undefined ? (isSelfOrStatic(scope) ? declaring : undefined) : symbols.classOf(named);
  return owner === undefined ? undefined : callableStatics(owner, symbols);
}

/**
 * The `method_declaration` that [value] provides data to, when it is the provider argument of `#[DataProvider(…)]`, or
 * of `new DataProvider(…)` passed to `#[DataCross]`, `#[DataZip]` or `#[DataUnion]`, directly or nested.
 */
function providerTestMethod(value: Node, root: Node, offset: number): Node | undefined {
  const call = callOf(value);
  if (call === undefined || argumentAt(argumentsOf(call), 0, 'provider')?.id !== value.id) {
    return undefined;
  }
  const isAttribute = call.type === 'attribute' && attributeName(call, root, offset) === DATA_PROVIDER;
  const attribute = call.type === 'object_creation_expression' ? combinatorOf(call, root, offset) : isAttribute ? call : undefined;
  // attribute, attribute_group, attribute_list, then what they stand on.
  const owner = attribute?.parent?.parent?.parent;
  return owner?.type === 'method_declaration' ? owner : undefined;
}

/** The attribute or `new` expression that [value] is an argument of. */
function callOf(value: Node): Node | undefined {
  return value.parent?.type === 'argument' ? (value.parent.parent?.parent ?? undefined) : undefined;
}

/**
 * The `#[DataCross]`, `#[DataZip]` or `#[DataUnion]` that [creation], a `new DataProvider(…)`, is an argument of,
 * directly or through nested `new DataCross`, `new DataZip` or `new DataUnion`, as Testo walks them.
 */
function combinatorOf(creation: Node, root: Node, offset: number): Node | undefined {
  if (createdClass(creation, root, offset) !== DATA_PROVIDER) {
    return undefined;
  }
  for (let wrapper = callOf(creation); wrapper !== undefined; wrapper = callOf(wrapper)) {
    if (wrapper.type === 'attribute') {
      return COMBINATORS.has(attributeName(wrapper, root, offset) ?? '') ? wrapper : undefined;
    }
    if (wrapper.type !== 'object_creation_expression' || !COMBINATORS.has(createdClass(wrapper, root, offset) ?? '')) {
      return undefined;
    }
  }
  return undefined;
}

/** The fully qualified, lower-case class name that the `new` expression [creation] creates. */
function createdClass(creation: Node, root: Node, offset: number): string | undefined {
  const created = creation.namedChildren.find((child) => child.type === 'name' || child.type === 'qualified_name');
  return created === undefined ? undefined : resolveClassName(created.text, root, offset).toLowerCase();
}

/** The class, trait or enum whose body declares [method], from [symbols]. */
function declaringClass(method: Node, root: Node, offset: number, symbols: SymbolTable): DeclaredClass | undefined {
  const name = method.parent?.parent?.childForFieldName('name')?.text;
  return name === undefined ? undefined : symbols.classOf(resolveClassName(`namespace\\${name}`, root, offset));
}

/** The methods of [cls] that are public, static and not abstract, as a callable array needs. */
function callableStatics(cls: DeclaredClass, symbols: SymbolTable): ClassMethod[] {
  return methodsOf(cls, symbols).filter(({ method }) => !method.modifiers.has('abstract') && isPublicStatic(method.modifiers));
}

/** A method with no visibility modifier is public. */
function isPublicStatic(modifiers: ReadonlySet<string>): boolean {
  return modifiers.has('static') && !modifiers.has('private') && !modifiers.has('protected');
}

function isSelfOrStatic(value: Node | undefined): boolean {
  const [scope, constant] = value?.type === 'class_constant_access_expression' ? value.namedChildren : [];
  return scope?.type === 'relative_scope' && ['self', 'static'].includes(scope.text.toLowerCase()) && constant?.text.toLowerCase() === 'class';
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
