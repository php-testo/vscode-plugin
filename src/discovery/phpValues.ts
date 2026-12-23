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
      return value === undefined ? [] : [name === null ? { value } : { name: name.text, value }];
    });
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
