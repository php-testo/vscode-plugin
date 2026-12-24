import type { Node, Parser } from 'web-tree-sitter';
import { NameScope } from './nameScope';
import { TestoAttributes } from './testoRules';

/** A warning on a `#[Group]` attribute: the UTF-16 offsets of the text it covers and its message. */
export interface GroupNameProblem {
  readonly start: number;
  readonly end: number;
  readonly message: string;
}

/** The inspection id a `@noinspection` docblock names to silence these warnings (spec S8, criterion 12). */
export const GROUP_NAME_INSPECTION = 'TestoGroupNameInspection';

// The texts of the IDEA plugin, `R:messages/TestoBundle.properties:152-156`.
const WITHOUT_NAMES = '#[Group] without names selects nothing';
const BLANK = 'Group name is blank';
const WHITESPACE = 'Group name has leading or trailing whitespace';
const EXCLUSION = 'Group name starts with "!" — the command line reads it as an exclusion, so the group cannot be selected with --group';
const COMMA = 'Group name contains a comma — the separator of the run configuration Group field; consider renaming';

/** The problem of one group name, the first that applies in IDEA's order (`K:tests/inspections/TestoGroupNameProblems.kt:9-15`). */
export function groupNameProblem(name: string): string | undefined {
  if (name.trim() === '') {
    return BLANK;
  }
  if (name.trim() !== name) {
    return WHITESPACE;
  }
  if (name.startsWith('!')) {
    return EXCLUSION;
  }
  return name.includes(',') ? COMMA : undefined;
}

/**
 * The warnings on every `#[\Testo\Filter\Group]` of a PHP file, in source order (spec S8, criteria 10–12): one on the
 * name of an attribute with no arguments, else one per string literal whose raw text has a problem. Other arguments
 * cannot be judged statically and get none, as in IDEA.
 */
export function groupNameProblems(source: string, parser: Parser): GroupNameProblem[] {
  const tree = parser.parse(source);
  if (tree === null) {
    return [];
  }
  try {
    const statements = tree.rootNode.namedChildren;
    const opening = statements.find((node) => node.type !== 'php_tag' && node.type !== 'text');
    if (opening !== undefined && suppresses(opening)) {
      return [];
    }
    const problems: GroupNameProblem[] = [];
    readStatements(statements, new NameScope(''), problems);
    return problems;
  } finally {
    tree.delete();
  }
}

/** Follows `namespace` and `use` in order, so each attribute name resolves as PHP resolves it there. */
function readStatements(statements: readonly Node[], initial: NameScope, problems: GroupNameProblem[]): void {
  let scope = initial;
  for (const statement of statements) {
    if (statement.type === 'namespace_definition') {
      const name = statement.childForFieldName('name')?.text ?? '';
      const body = statement.childForFieldName('body');
      if (body === null) {
        scope = new NameScope(name);
      } else {
        readStatements(body.namedChildren, new NameScope(name), problems);
      }
    } else if (statement.type === 'namespace_use_declaration') {
      scope.addImports(statement);
    } else {
      for (const attribute of statement.descendantsOfType('attribute')) {
        problems.push(...attributeProblems(attribute, scope));
      }
    }
  }
}

function attributeProblems(attribute: Node, scope: NameScope): GroupNameProblem[] {
  const name = attribute.firstNamedChild;
  if (name === null || scope.resolve(name).toLowerCase() !== TestoAttributes.group.toLowerCase() || isSuppressed(attribute)) {
    return [];
  }
  const args = (attribute.childForFieldName('parameters')?.namedChildren ?? []).filter((child) => child.type === 'argument');
  if (args.length === 0) {
    return [{ start: name.startIndex, end: name.endIndex, message: WITHOUT_NAMES }];
  }
  return args.flatMap((argument) => {
    const literal = argument.namedChildren.find((child) => contentsOf(child) !== undefined);
    const contents = literal === undefined ? undefined : contentsOf(literal);
    const message = contents === undefined ? undefined : groupNameProblem(contents);
    return literal === undefined || message === undefined ? [] : [{ start: literal.startIndex, end: literal.endIndex, message }];
  });
}

/**
 * The raw text of a string literal, as IDEA's `StringLiteralExpression.contents`: between the quotes, after a `b`
 * prefix, or the body of a heredoc or nowdoc; undefined for any other expression.
 */
function contentsOf(node: Node): string | undefined {
  if (node.type === 'string' || node.type === 'encapsed_string') {
    const quote = node.text.slice(-1);
    return node.text.slice(node.text.indexOf(quote) + 1, -1);
  }
  if (node.type === 'heredoc' || node.type === 'nowdoc') {
    // The lines between the opening and the closing marker line; PHP 7.3+ strips the closing marker's indentation
    // from each of them.
    const lines = node.text.split(/\r?\n/);
    const indent = /^[ \t]*/.exec(lines.at(-1) ?? '')?.[0] ?? '';
    return lines
      .slice(1, -1)
      .map((line) => (line.startsWith(indent) ? line.slice(indent.length) : line))
      .join('\n');
  }
  return undefined;
}

/** Whether a docblock right before a declaration or statement holding [attribute] names the inspection. */
function isSuppressed(attribute: Node): boolean {
  for (let node = attribute.parent; node !== null; node = node.parent) {
    if (/(_declaration|_definition|_statement)$/.test(node.type) && suppresses(node.previousNamedSibling)) {
      return true;
    }
  }
  return false;
}

/** Whether [node] is a docblock with `@noinspection` naming the inspection among other ids. */
function suppresses(node: Node | null): boolean {
  if (node?.type !== 'comment' || !node.text.startsWith('/**')) {
    return false;
  }
  return [...node.text.matchAll(/@noinspection\b([^\n*]*)/g)].some((match) =>
    (match[1] ?? '').split(/[\s,]+/).includes(GROUP_NAME_INSPECTION),
  );
}
