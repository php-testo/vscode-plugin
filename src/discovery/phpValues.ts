import type { Node } from 'web-tree-sitter';

/** The value of a string literal with no interpolation; undefined for any other expression. */
export function stringLiteral(node: Node | null | undefined): string | undefined {
  if (node?.type === 'string') {
    return node.text.slice(1, -1).replace(/\\([\\'])/g, '$1');
  }
  if (node?.type === 'encapsed_string' && node.namedChildren.every((child) => child.type === 'string_content')) {
    return node.namedChildren.map((child) => child.text).join('');
  }
  return undefined;
}

/** The key of an array element or a `yield` as PHP stores it: a string, or an integer for an integer literal. */
export type LiteralKey = string | number;

/** The key of `key => value` when it is a string or integer literal, null when there is no key, undefined otherwise. */
export function literalKey(entry: Node): LiteralKey | null | undefined {
  const parts = entry.namedChildren;
  if (parts.length < 2) {
    return null;
  }
  const key = parts[0];
  if (key?.type === 'integer' && /^\d+$/.test(key.text)) {
    return Number(key.text);
  }
  return stringLiteral(key);
}

/** One argument of a call or an attribute: its name when written as `name: value`, and the value. */
export interface Argument {
  readonly name?: string;
  readonly value: Node;
}

/** The arguments of an attribute, a call or a `new`, in order. */
export function argumentsOf(node: Node): Argument[] {
  const list =
    node.childForFieldName('parameters') ??
    node.childForFieldName('arguments') ??
    node.namedChildren.find((child) => child.type === 'arguments');
  return (list?.namedChildren ?? [])
    .filter((child) => child.type === 'argument')
    .flatMap((argument) => {
      const name = argument.childForFieldName('name');
      const value = argument.namedChildren.find((child) => child.id !== name?.id);
      if (value === undefined) {
        return [];
      }
      return [name === null ? (keywordNamed(value) ?? { value }) : { name: name.text, value }];
    });
}

/**
 * `include: value` or `require: value`, a keyword naming an argument (as `FinderConfig(include: …)` does, #591): the
 * grammar reads it as an include or require expression whose operand opens with an error node holding the colon.
 * Comments around the colon are children of that expression too, and are skipped.
 */
function keywordNamed(value: Node): Argument | undefined {
  const [colon, operand] = value.namedChildren.filter((child) => child.type !== 'comment');
  const keyword = value.child(0)?.text;
  const isKeywordExpression = /^(include|require)(_once)?_expression$/.test(value.type);
  return isKeywordExpression && keyword !== undefined && colon?.type === 'ERROR' && colon.text.trim() === ':' && operand !== undefined
    ? { name: keyword, value: operand }
    : undefined;
}

/** The argument at [position], or the one named [name]; named arguments come after the positional ones in PHP. */
export function argumentAt(args: readonly Argument[], position: number, name: string): Node | undefined {
  const named = args.find((argument) => argument.name === name);
  if (named !== undefined) {
    return named.value;
  }
  const positional = args[position];
  return positional !== undefined && positional.name === undefined ? positional.value : undefined;
}

/** A path as a config writes it: a string literal, or `__DIR__ . '<literal>'` (then [afterDir]). */
export interface PathExpression {
  /** The string literal that holds the path. */
  readonly literal: Node;
  readonly value: string;
  readonly afterDir: boolean;
}

/** [node] as a {@link PathExpression}; undefined for any other expression. */
export function pathExpression(node: Node | null | undefined): PathExpression | undefined {
  const value = stringLiteral(node);
  if (value !== undefined && node !== null && node !== undefined) {
    return { literal: node, value, afterDir: false };
  }
  const left = node?.type === 'binary_expression' ? node.childForFieldName('left') : null;
  const right = node?.childForFieldName('right');
  const rightValue = stringLiteral(right);
  if (left?.text.toUpperCase() === '__DIR__' && right !== null && right !== undefined && rightValue !== undefined && node?.children.some((child) => child.type === '.') === true) {
    return { literal: right, value: rightValue, afterDir: true };
  }
  return undefined;
}
