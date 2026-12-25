import type { Node, Parser } from 'web-tree-sitter';
import { lineStartOf, mutantEdit, type MutantContext } from './apply';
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
  const tree = parser.parse(text);
  try {
    return insertionIn(tree?.rootNode ?? null, text, line);
  } finally {
    tree?.delete();
  }
}

/** Whether each mutant's statement holds the annotation, by node id, for the text of its file they were found in. */
export type IgnoredVerdicts = Map<string, { readonly text: string; readonly ignored: Map<string, boolean> }>;

/**
 * [contexts] with each Apply row whose statement already holds the annotation as `testoMutant.apply.ignored` (#564;
 * `KI:TestoMutationIgnore.kt:29-33`): each file is read once and parsed once. With [verdicts], a file is parsed again
 * only when its text changed or it has a mutant not judged yet (#575 point 2).
 */
export function withIgnored(
  contexts: ReadonlyMap<string, MutantContext>,
  mutants: readonly Mutant[],
  textOf: (file: string) => string | undefined,
  parser: Parser,
  verdicts: IgnoredVerdicts = new Map(),
): Map<string, MutantContext> {
  const marked = new Map(contexts);
  const byFile = new Map<string, Mutant[]>();
  for (const mutant of mutants) {
    if (contexts.get(mutant.nodeId) === 'testoMutant.apply' && mutant.lines !== undefined) {
      byFile.set(mutant.file, [...(byFile.get(mutant.file) ?? []), mutant]);
    }
  }
  for (const [file, onFile] of byFile) {
    const text = textOf(file);
    if (text === undefined) {
      continue;
    }
    const known = verdicts.get(file);
    const judged = known?.text === text ? known.ignored : new Map<string, boolean>();
    verdicts.set(file, { text, ignored: judged });
    judge(text, onFile.filter((mutant) => !judged.has(mutant.nodeId)), parser, judged);
    for (const mutant of onFile) {
      if (judged.get(mutant.nodeId) === true) {
        marked.set(mutant.nodeId, 'testoMutant.apply.ignored');
      }
    }
  }
  return marked;
}

/** Records in [judged] whether the statement of each of [mutants] in [text] holds the annotation, with one parse. */
function judge(text: string, mutants: readonly Mutant[], parser: Parser, judged: Map<string, boolean>): void {
  if (mutants.length === 0) {
    return;
  }
  const tree = parser.parse(text);
  try {
    for (const mutant of mutants) {
      const line = mutant.lines?.first;
      judged.set(mutant.nodeId, line !== undefined && insertionIn(tree?.rootNode ?? null, text, line) === 'ignored');
    }
  } finally {
    tree?.delete();
  }
}

/** The insertion above the statement that opens 1-based [line] of [text], parsed as [root]. */
function insertionIn(root: Node | null, text: string, line: number): IgnoreInsertion | 'ignored' | undefined {
  const lineStart = lineStartOf(text, line);
  const lineText = lineStart === undefined ? undefined : /^[^\r\n]*/.exec(text.slice(lineStart))?.[0];
  const first = lineText?.search(/\S/) ?? -1;
  if (lineStart === undefined || first < 0) {
    return undefined;
  }
  const statement = statementAt(root?.descendantForIndex(lineStart + first) ?? null, text);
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
