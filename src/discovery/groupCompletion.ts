import type { Node, Parser } from 'web-tree-sitter';
import { importScopeOf } from './importScope';
import { argumentsOf, stringLiteral } from './phpValues';
import { TestoAttributes } from './testoRules';

/** The group names to offer at a caret, and the offsets of the string content a picked name replaces. */
export interface GroupCompletion {
  readonly names: readonly string[];
  readonly replace: { readonly start: number; readonly end: number };
}

const STRINGS = new Set(['string', 'encapsed_string']);

/**
 * The names of [known] to offer at [offset] of [source] (spec S20, criteria 10–12): only inside a string literal
 * argument of Testo's `#[Group]`, sorted, less the names the attribute's other arguments hold already.
 */
export function groupCompletionAt(source: string, offset: number, parser: Parser, known: readonly string[]): GroupCompletion | undefined {
  const tree = parser.parse(source);
  if (tree === null) {
    return undefined;
  }
  try {
    const literal = stringAt(tree.rootNode, offset);
    const attribute = literal === undefined ? undefined : groupAttributeOf(literal, tree.rootNode, offset);
    if (literal === undefined || attribute === undefined) {
      return undefined;
    }
    const used = new Set(
      argumentsOf(attribute)
        .filter((argument) => argument.value.id !== literal.id)
        .map((argument) => stringLiteral(argument.value)),
    );
    const names = [...new Set(known)].filter((name) => !used.has(name)).sort();
    return { names, replace: { start: literal.startIndex + 1, end: literal.endIndex - 1 } };
  } finally {
    tree.delete();
  }
}

/** The string literal with no interpolation whose content holds [offset], quotes excluded. */
function stringAt(root: Node, offset: number): Node | undefined {
  for (let node: Node | null = root.descendantForIndex(offset); node !== null; node = node.parent) {
    if (STRINGS.has(node.type)) {
      const inside = offset > node.startIndex && offset < node.endIndex;
      return inside && stringLiteral(node) !== undefined ? node : undefined;
    }
  }
  return undefined;
}

/** The attribute [literal] is a direct argument of, when that attribute is `\Testo\Filter\Group`. */
function groupAttributeOf(literal: Node, root: Node, offset: number): Node | undefined {
  const argument = literal.parent;
  const attribute = argument?.type === 'argument' ? (argument.parent?.parent ?? undefined) : undefined;
  const name = attribute?.type === 'attribute' ? attribute.namedChildren.find((child) => child.type === 'name' || child.type === 'qualified_name') : undefined;
  if (attribute === undefined || name === undefined) {
    return undefined;
  }
  return resolve(name.text, root, offset).toLowerCase() === TestoAttributes.group.toLowerCase() ? attribute : undefined;
}

/** The fully qualified class [name] at [offset] refers to, with a leading backslash. */
function resolve(name: string, root: Node, offset: number): string {
  if (name.startsWith('\\')) {
    return name;
  }
  if (/^namespace\\/i.test(name)) {
    return qualify(namespaceAt(root, offset), name.slice('namespace\\'.length));
  }
  const separator = name.indexOf('\\');
  const head = separator < 0 ? name : name.slice(0, separator);
  const imported = importScopeOf(root, offset).imports.get(head.toLowerCase());
  return imported === undefined ? qualify(namespaceAt(root, offset), name) : imported.fqn + (separator < 0 ? '' : name.slice(separator));
}

function qualify(namespace: string, name: string): string {
  return namespace === '' ? `\\${name}` : `\\${namespace}\\${name}`;
}

/** The namespace that holds [offset]: a `namespace A { … }` around it, else the last `namespace A;` before it. */
function namespaceAt(root: Node, offset: number): string {
  let namespace = '';
  for (const child of root.namedChildren) {
    if (child.type !== 'namespace_definition' || child.startIndex > offset) {
      continue;
    }
    const body = child.childForFieldName('body');
    const name = child.childForFieldName('name')?.text ?? '';
    if (body === null) {
      namespace = name;
    } else if (offset <= body.endIndex) {
      return name;
    }
  }
  return namespace.replace(/^\\/, '');
}
