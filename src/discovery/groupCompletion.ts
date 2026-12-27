import type { Node, Parser } from 'web-tree-sitter';
import { resolveClassName, stringAt } from './attributeCaret';
import { argumentsOf, stringLiteral } from './phpValues';
import { TestoAttributes } from './testoRules';

/** The group names to offer at a caret, and the offsets of the string content a picked name replaces. */
export interface GroupCompletion {
  readonly names: readonly string[];
  readonly replace: { readonly start: number; readonly end: number };
}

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

/** The attribute [literal] is a direct argument of, when that attribute is `\Testo\Filter\Group`. */
function groupAttributeOf(literal: Node, root: Node, offset: number): Node | undefined {
  const argument = literal.parent;
  const attribute = argument?.type === 'argument' ? (argument.parent?.parent ?? undefined) : undefined;
  const name = attribute?.type === 'attribute' ? attribute.namedChildren.find((child) => child.type === 'name' || child.type === 'qualified_name') : undefined;
  if (attribute === undefined || name === undefined) {
    return undefined;
  }
  return resolveClassName(name.text, root, offset).toLowerCase() === TestoAttributes.group.toLowerCase() ? attribute : undefined;
}
