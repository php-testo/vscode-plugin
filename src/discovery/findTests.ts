import type { Node, Parser } from 'web-tree-sitter';
import { isTestClass, isTestFunction, isTestMethod, type Declaration } from './testoRules';

/** A declaration found in a file, with zero-based lines of its name and of the end of its body. */
export interface FoundDeclaration {
  readonly name: string;
  readonly line: number;
  readonly endLine: number;
}

export interface FoundClass extends FoundDeclaration {
  /** Fully qualified, with the leading backslash. */
  readonly fqn: string;
  readonly methods: readonly FoundDeclaration[];
}

export interface FoundFunction extends FoundDeclaration {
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

/**
 * Finds the Testo tests of a PHP file by reading its declarations the way the IDEA plugin tells them apart, without
 * loading other files: a class is never followed to its parents. Only top-level and namespace-level declarations
 * count, so interfaces, traits, enums and anonymous classes are left out.
 */
export function findTests(source: string, parser: Parser): FoundTests {
  const tree = parser.parse(source);
  if (tree === null) {
    return { classes: [], functions: [] };
  }
  try {
    const reader = new DeclarationReader();
    reader.readStatements(tree.rootNode.namedChildren);
    return { classes: reader.classes, functions: reader.functions };
  } finally {
    tree.delete();
  }
}

class DeclarationReader {
  readonly classes: FoundClass[] = [];
  readonly functions: FoundFunction[] = [];
  private scope = new NameScope('');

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
    if (name === null) {
      return;
    }
    const header = this.declarationOf(node);
    const methods = (node.childForFieldName('body')?.namedChildren ?? [])
      .filter((member) => member.type === 'method_declaration')
      .map((method) => ({ ...this.declarationOf(method), found: found(method) }))
      .filter((method): method is Declaration & { found: FoundDeclaration } => method.found !== undefined)
      .filter((method) => isTestMethod(method, header))
      .map((method) => method.found);
    if (isTestClass({ ...header, found: { name: name.text } }, methods.length)) {
      this.classes.push({ name: name.text, ...lines(node, name), fqn: this.scope.qualify(name.text), methods });
    }
  }

  private readFunction(node: Node): void {
    const declaration = found(node);
    if (declaration !== undefined && isTestFunction(this.declarationOf(node))) {
      this.functions.push({ ...declaration, fqn: this.scope.qualify(declaration.name) });
    }
  }

  private declarationOf(node: Node): Declaration {
    return { attributes: this.attributesOf(node), modifiers: modifiersOf(node) };
  }

  private attributesOf(node: Node): string[] {
    const list = node.childForFieldName('attributes');
    if (list === null) {
      return [];
    }
    return list.descendantsOfType('attribute').flatMap((attribute) => {
      const name = attribute.firstNamedChild;
      return name === null ? [] : [this.scope.resolve(name)];
    });
  }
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
    return this.namespace === '' ? `\\${name}` : `\\${this.namespace}\\${name}`;
  }
}

function found(node: Node): FoundDeclaration | undefined {
  const name = node.childForFieldName('name');
  return name === null ? undefined : { name: name.text, ...lines(node, name) };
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
