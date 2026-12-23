import type { Node, Parser } from 'web-tree-sitter';
import { dataSetsOfBody } from './dataSets';
import { argumentAt, argumentsOf, stringLiteral } from './phpValues';
import { testChildren, type FoundChild, type TestAttribute } from './testChildren';
import {
  DATA_ATTRIBUTES,
  isRectorCase,
  kindsOfFunction,
  kindsOfMethod,
  TestoAttributes,
  type Declaration,
  type DiscoveryRules,
  type TestKind,
} from './testoRules';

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

const MODIFIER_NODES: Readonly<Record<string, string>> = {
  abstract_modifier: 'abstract',
  final_modifier: 'final',
  readonly_modifier: 'readonly',
  static_modifier: 'static',
  var_modifier: 'public',
};

/** The attribute classes compared by name; PHP class names ignore case. */
const KNOWN_ATTRIBUTES = new Map(
  [...Object.values(TestoAttributes), ...DATA_ATTRIBUTES].map((name) => [name.toLowerCase(), name]),
);

/**
 * Finds the Testo tests of a PHP file under Testo's rules (spec S2, criteria 1-12) and the plugins of its suite,
 * without loading other files: a class is never followed to its parents. Only top-level and namespace-level
 * declarations count, so interfaces, traits, enums and anonymous classes are left out.
 */
export function findTests(source: string, parser: Parser, rules: DiscoveryRules = {}): FoundTests {
  const tree = parser.parse(source);
  if (tree === null) {
    return { classes: [], functions: [] };
  }
  try {
    const statements = tree.rootNode.namedChildren;
    const reader = new DeclarationReader(rules, FileSymbols.of(statements));
    reader.readStatements(statements);
    return { classes: reader.classes, functions: reader.functions };
  } finally {
    tree.delete();
  }
}

/** The functions and the methods of the classes one file declares, by lower-case fully qualified name. */
class FileSymbols {
  readonly functions = new Map<string, Node>();
  readonly methods = new Map<string, Map<string, Node>>();

  static of(statements: readonly Node[]): FileSymbols {
    const symbols = new FileSymbols();
    symbols.read(statements, '');
    return symbols;
  }

  private read(statements: readonly Node[], namespace: string): void {
    let current = namespace;
    for (const node of statements) {
      const name = node.childForFieldName('name')?.text;
      if (node.type === 'namespace_definition') {
        const body = node.childForFieldName('body');
        if (body === null) {
          current = name ?? '';
        } else {
          this.read(body.namedChildren, name ?? '');
        }
      } else if (name !== undefined && node.type === 'function_definition') {
        this.functions.set(qualify(current, name).toLowerCase(), node);
      } else if (name !== undefined && node.type === 'class_declaration') {
        const methods = new Map<string, Node>();
        for (const method of node.childForFieldName('body')?.namedChildren ?? []) {
          const methodName = method.type === 'method_declaration' ? method.childForFieldName('name')?.text : undefined;
          if (methodName !== undefined) {
            methods.set(methodName.toLowerCase(), method);
          }
        }
        this.methods.set(qualify(current, name).toLowerCase(), methods);
      }
    }
  }
}

class DeclarationReader {
  readonly classes: FoundClass[] = [];
  readonly functions: FoundFunction[] = [];
  private scope = new NameScope('');

  constructor(
    private readonly rules: DiscoveryRules,
    private readonly symbols: FileSymbols,
  ) {}

  readStatements(statements: readonly Node[]): void {
    for (const statement of statements) {
      this.readStatement(statement);
    }
  }

  private readStatement(node: Node): void {
    switch (node.type) {
      case 'namespace_definition':
        this.readNamespace(node);
        break;
      case 'namespace_use_declaration':
        this.scope.addImports(node);
        break;
      case 'class_declaration':
        this.readClass(node);
        break;
      case 'function_definition':
        this.readFunction(node);
        break;
    }
  }

  private readNamespace(node: Node): void {
    const name = node.childForFieldName('name')?.text ?? '';
    const body = node.childForFieldName('body');
    this.scope = new NameScope(name);
    if (body === null) {
      return;
    }
    this.readStatements(body.namedChildren);
    this.scope = new NameScope('');
  }

  private readClass(node: Node): void {
    const name = node.childForFieldName('name');
    if (name === null || hasErrorOutsideMethods(node)) {
      return;
    }
    const fqn = this.scope.qualify(name.text);
    const declaration = this.declarationOf(node, name.text);
    const header = { name: name.text, fqn, ...lines(node, name) };
    if (isRectorCase(declaration, this.rules)) {
      this.classes.push({ ...header, methods: [], runType: 'rector-fixture' });
      return;
    }
    const classTags = groupsOf(this.attributesOf(node));
    const methods = (node.childForFieldName('body')?.namedChildren ?? [])
      .filter((member) => member.type === 'method_declaration' && !hasError(member))
      .flatMap((method) => {
        const methodName = method.childForFieldName('name');
        if (methodName === null) {
          return [];
        }
        const returnType = method.childForFieldName('return_type')?.text.toLowerCase();
        const methodDeclaration = { ...this.declarationOf(method, methodName.text), ...(returnType === undefined ? {} : { returnType }) };
        const kinds = kindsOfMethod(methodDeclaration, declaration, this.rules);
        return kinds.length === 0 ? [] : [this.test(method, methodName, kinds, classTags, fqn)];
      });
    if (methods.length > 0) {
      this.classes.push({ ...header, methods });
    }
  }

  private readFunction(node: Node): void {
    const name = node.childForFieldName('name');
    if (name === null || hasError(node)) {
      return;
    }
    const kinds = kindsOfFunction(this.declarationOf(node, name.text), this.rules);
    if (kinds.length > 0) {
      this.functions.push({ ...this.test(node, name, kinds, [], undefined), fqn: this.scope.qualify(name.text) });
    }
  }

  /** A method of the class [owner], or a free function when [owner] is undefined. */
  private test(node: Node, name: Node, kinds: readonly TestKind[], ownerTags: readonly string[], owner?: string): FoundTest {
    const attributes = this.attributesOf(node);
    const children = testChildren({
      ...lines(node, name),
      kinds,
      attributes,
      dataSetsOf: (attribute) => dataSetsOfBody(this.providerOf(attribute, owner)?.childForFieldName('body') ?? null),
    });
    const tags = [...new Set([...groupsOf(attributes), ...ownerTags])];
    return { name: name.text, ...lines(node, name), tags, children };
  }

  /**
   * The method or function a `#[DataProvider]` names, among this file's declarations: `'name'`, a method of [owner]
   * (static or not) else a function, or `[X::class, 'name']`, a static method of X (criterion 6).
   */
  private providerOf(attribute: Node, owner: string | undefined): Node | undefined {
    const value = argumentAt(argumentsOf(attribute), 0, 'provider');
    const name = stringLiteral(value);
    if (name !== undefined) {
      const method = owner === undefined ? undefined : this.symbols.methods.get(owner.toLowerCase())?.get(name.toLowerCase());
      return method ?? this.symbols.functions.get(`\\${name.replace(/^\\/, '')}`.toLowerCase());
    }
    const [target, method] = value?.type === 'array_creation_expression' ? value.namedChildren : [];
    const methodName = stringLiteral(method?.namedChildren[0]);
    const cls = target?.namedChildren[0];
    if (methodName === undefined || cls?.type !== 'class_constant_access_expression' || value?.namedChildren.length !== 2) {
      return undefined;
    }
    const [classNode, constant] = cls.namedChildren;
    if (classNode === undefined || constant?.text.toLowerCase() !== 'class') {
      return undefined;
    }
    const fqn = classNode.type === 'relative_scope' ? owner : this.scope.resolve(classNode);
    const found = fqn === undefined ? undefined : this.symbols.methods.get(fqn.toLowerCase())?.get(methodName.toLowerCase());
    return found !== undefined && modifiersOf(found).has('static') ? found : undefined;
  }

  private declarationOf(node: Node, name: string): Declaration {
    return { name, attributes: this.attributesOf(node).map((attribute) => attribute.name), modifiers: modifiersOf(node) };
  }

  private attributesOf(node: Node): TestAttribute[] {
    const list = node.childForFieldName('attributes');
    if (list === null) {
      return [];
    }
    return list.descendantsOfType('attribute').flatMap((attribute) => {
      const name = attribute.firstNamedChild;
      if (name === null) {
        return [];
      }
      const resolved = this.scope.resolve(name);
      return [{ name: KNOWN_ATTRIBUTES.get(resolved.toLowerCase()) ?? resolved, node: attribute }];
    });
  }
}

/** The names of `#[Group(...)]` that are string literals, blank ones dropped (criterion 11). */
function groupsOf(attributes: readonly TestAttribute[]): string[] {
  return attributes
    .filter((attribute) => attribute.name === TestoAttributes.group)
    .flatMap((attribute) => argumentsOf(attribute.node).map((argument) => stringLiteral(argument.value)))
    .filter((name): name is string => name !== undefined && name.trim() !== '');
}

function hasError(node: Node): boolean {
  return node.type === 'ERROR' || node.descendantsOfType('ERROR').length > 0;
}

/** Whether a class has a syntax error that is not inside one of its methods (criterion 12). */
function hasErrorOutsideMethods(node: Node): boolean {
  return node.descendantsOfType('ERROR').some((error) => {
    for (let parent = error.parent; parent !== null && parent.id !== node.id; parent = parent.parent) {
      if (parent.type === 'method_declaration') {
        return false;
      }
    }
    return true;
  });
}

/** The namespace a declaration is in and the class imports it sees. */
class NameScope {
  private readonly imports = new Map<string, string>();
  private readonly namespace: string;

  constructor(namespace: string) {
    this.namespace = namespace.replace(/^\\/, '');
  }

  /** Reads `use A\B as C;` and `use A\{B, C};`; function and constant imports are left out. */
  addImports(node: Node): void {
    if (node.children.some((child) => child.type === 'function' || child.type === 'const')) {
      return;
    }
    const group = node.childForFieldName('body');
    const prefix = group === null ? '' : (node.namedChildren.find((child) => child.type === 'namespace_name')?.text ?? '');
    for (const clause of (group ?? node).namedChildren) {
      if (clause.type === 'namespace_use_clause') {
        this.addImport(clause, prefix);
      }
    }
  }

  private addImport(clause: Node, prefix: string): void {
    const name = clause.firstNamedChild?.text.replace(/^\\/, '');
    if (name === undefined) {
      return;
    }
    const fqn = '\\' + (prefix === '' ? '' : prefix.replace(/^\\/, '') + '\\') + name;
    const alias = clause.childForFieldName('alias')?.text ?? fqn.slice(fqn.lastIndexOf('\\') + 1);
    this.imports.set(alias.toLowerCase(), fqn);
  }

  /** The fully qualified class a name node refers to. */
  resolve(name: Node): string {
    const text = name.text;
    if (text.startsWith('\\')) {
      return text;
    }
    if (name.type === 'relative_name') {
      return this.qualify(text.replace(/^namespace\\/i, ''));
    }
    const separator = text.indexOf('\\');
    const head = separator < 0 ? text : text.slice(0, separator);
    const imported = this.imports.get(head.toLowerCase());
    return imported === undefined ? this.qualify(text) : imported + (separator < 0 ? '' : text.slice(separator));
  }

  qualify(name: string): string {
    return qualify(this.namespace, name);
  }
}

function qualify(namespace: string, name: string): string {
  const prefix = namespace.replace(/^\\/, '');
  return prefix === '' ? `\\${name}` : `\\${prefix}\\${name}`;
}

function lines(node: Node, name: Node): { line: number; endLine: number } {
  return { line: name.startPosition.row, endLine: node.endPosition.row };
}

function modifiersOf(node: Node): Set<string> {
  const modifiers = new Set<string>();
  for (const child of node.children) {
    const modifier = child.type === 'visibility_modifier' ? child.text.toLowerCase() : MODIFIER_NODES[child.type];
    if (modifier !== undefined) {
      modifiers.add(modifier);
    }
  }
  return modifiers;
}
