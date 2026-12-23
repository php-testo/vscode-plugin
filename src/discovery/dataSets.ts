import type { Node } from 'web-tree-sitter';
import { literalKey, type LiteralKey } from './phpValues';

/** One data set a provider gives, at the line that writes it, with its key when the source fixes it. */
export interface DataSetSource {
  readonly line: number;
  readonly endLine: number;
  readonly key?: LiteralKey;
}

/**
 * The data sets of a provider's body when they can be counted without running it (spec S2, Q2): one per `yield` when
 * every `yield` is a statement of the body itself and none is `yield from`; else, with no `yield`, one per element of
 * the body's only `return` when it returns an array literal with no spread. Undefined in every other case.
 */
export function dataSetsOfBody(body: Node | null): DataSetSource[] | undefined {
  if (body === null) {
    return undefined;
  }
  const yields = body.descendantsOfType('yield_expression');
  if (yields.length > 0) {
    const direct = yields.every(
      (node) => node.parent?.type === 'expression_statement' && node.parent.parent?.id === body.id && !isYieldFrom(node),
    );
    return direct ? keyed(yields.map((node) => ({ node, entry: node.namedChildren[0] }))) : undefined;
  }
  const returns = body.descendantsOfType('return_statement');
  const array = returns.length === 1 && returns[0]?.parent?.id === body.id ? returns[0].namedChildren[0] : undefined;
  if (array?.type !== 'array_creation_expression') {
    return undefined;
  }
  const elements = array.namedChildren.filter((child) => child.type === 'array_element_initializer');
  if (elements.some((element) => element.namedChildren.some((part) => part.type === 'variadic_unpacking'))) {
    return undefined;
  }
  return keyed(elements.map((element) => ({ node: element, entry: element })));
}

function isYieldFrom(node: Node): boolean {
  return /^yield\s+from\b/i.test(node.text);
}

/** The data sets with the keys PHP gives them: a literal key, else the next integer after the largest so far. */
function keyed(entries: readonly { node: Node; entry: Node | undefined }[]): DataSetSource[] {
  let next: number | undefined = 0;
  return entries.map(({ node, entry }) => {
    const written = entry === undefined || entry.type !== 'array_element_initializer' ? null : literalKey(entry);
    let key: LiteralKey | undefined;
    if (written === null) {
      key = next;
      next = next === undefined ? undefined : next + 1;
    } else {
      key = written;
      if (written === undefined) {
        next = undefined;
      } else if (typeof written === 'number' && next !== undefined) {
        next = Math.max(next, written + 1);
      }
    }
    const source = { line: node.startPosition.row, endLine: node.endPosition.row };
    return key === undefined ? source : { ...source, key };
  });
}
