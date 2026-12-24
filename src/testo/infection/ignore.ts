import type { Node, Parser } from 'web-tree-sitter';
import { lineStartOf, mutantEdit } from './apply';
import type { Mutant } from './model';

/** The one annotation Infection reads: it covers every mutator of the node it precedes. */
export const IGNORE_ANNOTATION = '@infection-ignore-all';

/**
 * The parents whose children own a line, what PhpStorm reads as a GroupStatement, a PhpClass or the file
 * (`PS:PhpStormTestoPhp.kt:64-77`): a block, a case of a switch, an alternative-syntax block, a class or enum body.
 */
const STATEMENT_PARENTS: ReadonlySet<string> = new Set([
  'compound_statement',
  'case_statement',
  'default_statement',
  'colon_block',
  'declaration_list',
  'enum_declaration_list',
  'program',
]);

/** A comment line to insert at [offset], a line start; [line] and [column] place the cursor on the statement after it. */
export interface IgnoreInsertion {
  readonly offset: number;
  readonly text: string;
  readonly line: number;
  readonly column: number;
}

/**
 * `<indent>// @infection-ignore-all` above the statement or member [mutant]'s first line opens (spec S9, criterion 21;
 * `KI:TestoMutationIgnore.kt:25-79`). Only where Apply is possible; `ignored` when a comment above it already holds the
 * annotation.
 */
export function ignoreInsertion(text: string, mutant: Mutant, parser: Parser): IgnoreInsertion | 'ignored' | undefined {
  const line = mutant.lines?.first;
  if (line === undefined || mutantEdit(text, mutant, 'apply') === undefined) {
    return undefined;
  }
  const lineStart = lineStartOf(text, line);
  const lineText = lineStart === undefined ? undefined : /^[^\r\n]*/.exec(text.slice(lineStart))?.[0];
  const first = lineText?.search(/\S/) ?? -1;
  if (lineStart === undefined || first < 0) {
    return undefined;
  }
  const tree = parser.parse(text);
  try {
    const statement = statementAt(tree?.rootNode.descendantForIndex(lineStart + first) ?? null, text);
    if (statement === undefined) {
      return undefined;
    }
    if (isAnnotated(statement)) {
      return 'ignored';
    }
    const start = lineStartOf(text, statement.startPosition.row + 1) ?? 0;
    const indent = text.slice(start, statement.startIndex);
    const eol = text.includes('\r\n') ? '\r\n' : '\n';
    return { offset: start, text: `${indent}// ${IGNORE_ANNOTATION}${eol}`, line: statement.startPosition.row + 1, column: indent.length };
  } finally {
    tree?.delete();
  }
}

/** The node holding [leaf] whose parent owns lines and that opens its line: what the comment goes above. */
function statementAt(leaf: Node | null, text: string): Node | undefined {
  for (let node = leaf; node !== null && node.type !== 'program'; node = node.parent) {
    const parent = node.parent;
    const lineStart = text.lastIndexOf('\n', node.startIndex - 1) + 1;
    if (parent !== null && STATEMENT_PARENTS.has(parent.type) && text.slice(lineStart, node.startIndex).trim() === '') {
      return node;
    }
  }
  return undefined;
}

/** Whether a comment right above [statement] holds the annotation. */
function isAnnotated(statement: Node): boolean {
  for (let sibling = statement.previousSibling; sibling?.type === 'comment'; sibling = sibling.previousSibling) {
    if (sibling.text.includes(IGNORE_ANNOTATION)) {
      return true;
    }
  }
  return false;
}
