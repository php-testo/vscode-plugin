import type { Node, Parser } from 'web-tree-sitter';
import { dataSetsOfBody, type DataSetSource } from './dataSets';
import { NameScope } from './nameScope';
import { argumentAt, argumentsOf, stringLiteral } from './phpValues';
import { DATA_ATTRIBUTES, TestoAttributes, type Declaration, type MethodDeclaration } from './testoRules';

/**
 * Where a `#[DataProvider]` takes its data sets from: `'name'`, a method of the class the test runs in or else a
 * function; or `[X::class, 'name']`, a static method of X (`self::class` and `static::class` name the declaring class).
 */
export type ProviderRef =
  | { readonly kind: 'name'; readonly name: string }
  | { readonly kind: 'static'; readonly owner: string; readonly method: string };

/** An attribute with its class resolved and what discovery reads from its arguments. Lines are zero-based. */
export interface DeclaredAttribute {
  /** Fully qualified with the leading backslash; Testo's attributes in their canonical case. */
  readonly name: string;
  /** The source text with its whitespace collapsed. */
  readonly label: string;
  readonly line: number;
  readonly endLine: number;
  /** For `#[Group]`: the literal, non-blank names. */
  readonly groups: readonly string[];
  /** For `#[DataSet]`: its literal name. */
  readonly dataSetName?: string;
  /** For `#[DataProvider]`: the provider, when it is written in a form discovery reads. */
  readonly provider?: ProviderRef;
}

/** A method or a function: its name line and column, the end of its body, attributes and lower-case modifiers. */
export interface DeclaredCallable {
  readonly name: string;
  readonly line: number;
  readonly column: number;
  readonly endLine: number;
  readonly attributes: readonly DeclaredAttribute[];
  readonly modifiers: ReadonlySet<string>;
  /** The declared return type in lower case. */
  readonly returnType?: string;
  /** The data sets its body gives as a provider, when they can be counted (spec S2, Q2). */
  readonly dataSets?: readonly DataSetSource[];
  /** Whether it holds a syntax error (spec S2, criterion 12). */
  readonly broken: boolean;
}

export type ClassKind = 'class' | 'interface' | 'trait' | 'enum';

export interface DeclaredClass {
  readonly kind: ClassKind;
  readonly name: string;
  /** Fully qualified, with the leading backslash. */
  readonly fqn: string;
  readonly line: number;
  readonly endLine: number;
  readonly attributes: readonly DeclaredAttribute[];
  readonly modifiers: ReadonlySet<string>;
  /** The parent class, fully qualified. */
  readonly parent?: string;
  /** The interfaces it implements, or an interface extends, fully qualified. */
  readonly interfaces: readonly string[];
  /** The traits it uses, fully qualified. */
  readonly traits: readonly string[];
  readonly methods: readonly DeclaredCallable[];
}

export interface DeclaredFunction extends DeclaredCallable {
  /** Fully qualified, with the leading backslash. */
  readonly fqn: string;
}

/** What one PHP file declares at the top level and in namespaces, in source order. */
export interface FileDeclarations {
  readonly classes: readonly DeclaredClass[];
  readonly functions: readonly DeclaredFunction[];
}

const CLASS_KINDS: Readonly<Record<string, ClassKind>> = {
  class_declaration: 'class',
  interface_declaration: 'interface',
  trait_declaration: 'trait',
  enum_declaration: 'enum',
};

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
 * The classes, interfaces, traits, enums and functions a PHP file declares. A class with a syntax error outside its
 * methods is left out (spec S2, criterion 12); anonymous classes are never read.
 */
export function readDeclarations(source: string, parser: Parser): FileDeclarations {
  const tree = parser.parse(source);
  if (tree === null) {
    return { classes: [], functions: [] };
  }
  try {
    return readDeclarationsOf(tree.rootNode);
  } finally {
    tree.delete();
  }
}

/** [readDeclarations] of a tree parsed already. */
export function readDeclarationsOf(root: Node): FileDeclarations {
  const reader = new DeclarationReader();
  reader.readStatements(root.namedChildren);
  return { classes: reader.classes, functions: reader.functions };
}

/** What Testo's rules read of a declaration, with [attributes] (its own, or inherited ones too). */
export function declarationOf(declared: DeclaredClass | DeclaredCallable, attributes: readonly DeclaredAttribute[]): Declaration {
  return { name: declared.name, attributes: attributes.map((attribute) => attribute.name), modifiers: declared.modifiers };
}

/** [declarationOf] for a method, with its return type. */
export function methodDeclarationOf(method: DeclaredCallable, attributes: readonly DeclaredAttribute[]): MethodDeclaration {
  const declaration = declarationOf(method, attributes);
  return method.returnType === undefined ? declaration : { ...declaration, returnType: method.returnType };
}

class DeclarationReader {
  readonly classes: DeclaredClass[] = [];
  readonly functions: DeclaredFunction[] = [];
  private scope = new NameScope('');

  readStatements(statements: readonly Node[]): void {
    for (const statement of statements) {
      this.readStatement(statement);
    }
  }

  private readStatement(node: Node): void {
    const kind = CLASS_KINDS[node.type];
    if (kind !== undefined) {
      this.readClass(node, kind);
    } else if (node.type === 'namespace_definition') {
      this.readNamespace(node);
    } else if (node.type === 'namespace_use_declaration') {
      this.scope.addImports(node);
    } else if (node.type === 'function_definition') {
      const name = node.childForFieldName('name');
      if (name !== null) {
        this.functions.push({ ...this.callable(node, name), fqn: this.scope.qualify(name.text) });
      }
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

  private readClass(node: Node, kind: ClassKind): void {
    const name = node.childForFieldName('name');
    if (name === null || hasErrorOutsideMethods(node)) {
      return;
    }
    const fqn = this.scope.qualify(name.text);
    const members = node.childForFieldName('body')?.namedChildren ?? [];
    const names = (clause: string): string[] =>
      node.namedChildren
        .filter((child) => child.type === clause)
        .flatMap((child) => child.namedChildren.filter(isName).map((part) => this.scope.resolve(part)));
    const extended = names('base_clause');
    const [parent] = kind === 'class' ? extended : [];
    this.classes.push({
      kind,
      name: name.text,
      fqn,
      line: name.startPosition.row,
      endLine: node.endPosition.row,
      attributes: this.attributesOf(node, fqn),
      modifiers: modifiersOf(node),
      ...(parent === undefined ? {} : { parent }),
      interfaces: kind === 'interface' ? extended : names('class_interface_clause'),
      traits: members
        .filter((member) => member.type === 'use_declaration')
        .flatMap((use) => use.namedChildren.filter(isName).map((part) => this.scope.resolve(part))),
      methods: members.flatMap((member) => {
        const methodName = member.type === 'method_declaration' ? member.childForFieldName('name') : null;
        return methodName === null ? [] : [this.callable(member, methodName, fqn)];
      }),
    });
  }

  /** A method of the class [owner], or a free function when [owner] is undefined. */
  private callable(node: Node, name: Node, owner?: string): DeclaredCallable {
    const returnType = node.childForFieldName('return_type')?.text.toLowerCase();
    const dataSets = dataSetsOfBody(node.childForFieldName('body'));
    return {
      name: name.text,
      line: name.startPosition.row,
      column: name.startPosition.column,
      endLine: node.endPosition.row,
      attributes: this.attributesOf(node, owner),
      modifiers: modifiersOf(node),
      ...(returnType === undefined ? {} : { returnType }),
      ...(dataSets === undefined ? {} : { dataSets }),
      broken: node.type === 'ERROR' || node.descendantsOfType('ERROR').length > 0,
    };
  }

  private attributesOf(node: Node, owner: string | undefined): DeclaredAttribute[] {
    const list = node.childForFieldName('attributes');
    if (list === null) {
      return [];
    }
    return list.descendantsOfType('attribute').flatMap((attribute) => {
      const nameNode = attribute.firstNamedChild;
      if (nameNode === null) {
        return [];
      }
      const resolved = this.scope.resolve(nameNode);
      const name = KNOWN_ATTRIBUTES.get(resolved.toLowerCase()) ?? resolved;
      const args = argumentsOf(attribute);
      const dataSetName = name === TestoAttributes.dataSet ? stringLiteral(argumentAt(args, 1, 'name')) : undefined;
      const provider = name === TestoAttributes.dataProvider ? this.providerRef(argumentAt(args, 0, 'provider'), owner) : undefined;
      return [
        {
          name,
          label: attribute.text.replace(/\s+/g, ' '),
          line: attribute.startPosition.row,
          endLine: attribute.endPosition.row,
          groups: name === TestoAttributes.group ? groupNames(args.map((argument) => argument.value)) : [],
          ...(dataSetName === undefined ? {} : { dataSetName }),
          ...(provider === undefined ? {} : { provider }),
        },
      ];
    });
  }

  /** Reads `'name'` and `[X::class, 'name']` (spec S2, criterion 6); any other form gives no provider. */
  private providerRef(value: Node | undefined, owner: string | undefined): ProviderRef | undefined {
    const name = stringLiteral(value);
    if (name !== undefined) {
      return { kind: 'name', name };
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
    const ownerFqn = classNode.type === 'relative_scope' ? owner : this.scope.resolve(classNode);
    return ownerFqn === undefined ? undefined : { kind: 'static', owner: ownerFqn, method: methodName };
  }
}

function isName(node: Node): boolean {
  return node.type === 'name' || node.type === 'qualified_name' || node.type === 'relative_name';
}

/** The names of `#[Group(...)]` that are string literals, blank ones dropped (spec S2, criterion 11). */
function groupNames(values: readonly Node[]): string[] {
  return values.map((value) => stringLiteral(value)).filter((name): name is string => name !== undefined && name.trim() !== '');
}

/** Whether a class has a syntax error that is not inside one of its methods (spec S2, criterion 12). */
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
