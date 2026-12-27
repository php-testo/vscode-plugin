import type { Node } from 'web-tree-sitter';
import { importScopeOf } from './importScope';
import { stringLiteral } from './phpValues';

const STRINGS = new Set(['string', 'encapsed_string']);

/** The string literal with no interpolation whose content holds [offset], quotes excluded. */
export function stringAt(root: Node, offset: number): Node | undefined {
  for (let node: Node | null = root.descendantForIndex(offset); node !== null; node = node.parent) {
    if (STRINGS.has(node.type)) {
      const inside = offset > node.startIndex && offset < node.endIndex;
      return inside && stringLiteral(node) !== undefined ? node : undefined;
    }
  }
  return undefined;
}

/** The fully qualified class [name] written at [offset] of the file [root] refers to, with a leading backslash. */
export function resolveClassName(name: string, root: Node, offset: number): string {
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
