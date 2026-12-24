import type { Node, Parser } from 'web-tree-sitter';
import { readDeclarationsOf } from '../discovery/declarations';
import { importScopeOf } from '../discovery/importScope';
import { isTestoClass } from '../discovery/testoFile';
import type { DiscoveryRules } from '../discovery/testoRules';
import { attributeImport } from './templates';

/** A text to insert at an offset. */
export interface Insertion {
  readonly offset: number;
  readonly text: string;
}

/** A text that takes the place of the [length] characters at its offset. */
export interface Replacement extends Insertion {
  readonly length: number;
}

/** What «Generate Testo Test Method» writes: the method as a snippet, and a `use` of `Testo\Test` when needed. */
export interface GeneratedTestMethod {
  /** The snippet text, its name a `${1:Name}` tab stop; it replaces the blanks between `{` and `}` of a one-line body. */
  readonly method: Replacement;
  readonly use?: Insertion;
}

const ANCHORS = new Set(['comment', 'property_declaration', 'const_declaration', 'method_declaration', '{']);

/**
 * The test method «Generate Testo Test Method» inserts at [offset] (spec S8, criterion 9), or `undefined` when the
 * caret is not in a Testo class. It goes after IDEA's anchor (`PS:actions/TestoGenerateMethodActionBase.kt:105-147`):
 * the comment, property or constant group, method or `{` that holds or precedes the caret, a docblock standing for the
 * element it documents; else after the last member. [indentUnit] indents the members of a class that has none;
 * [rules] are those of the file's suite.
 */
export function generateTestMethod(
  source: string,
  offset: number,
  parser: Parser,
  indentUnit: string,
  rules: DiscoveryRules = {},
): GeneratedTestMethod | undefined {
  const tree = parser.parse(source);
  if (tree === null) {
    return undefined;
  }
  try {
    const cls = classAt(tree.rootNode, offset);
    const body = cls?.childForFieldName('body');
    // A method body without its `}` takes the class's: the class body then ends in a missing brace.
    if (cls === undefined || body === null || body === undefined || body.lastChild?.isMissing !== false || !isTesto(cls, tree.rootNode, rules)) {
      return undefined;
    }
    const anchor = anchorOf(body, offset);
    const indent = memberIndent(source, cls, body, indentUnit);
    const lines = ['#[Test]', 'public function test${1:Name}(): void', '{', '}'].map((line) => indent + line).join('\n');
    const reference = attributeImport(importScopeOf(tree.rootNode, cls.startIndex), '\\Testo\\Test');
    const method = lines.replace('#[Test]', `#[${reference.name}]`);
    const membersFollow = body.namedChildren.some((member) => member.startIndex >= anchor.endIndex);
    // `{}` or `{ }` on one line: the class's `}` goes on a line of its own.
    const gap = source.slice(anchor.endIndex, body.lastChild.startIndex);
    const closingFollows = !membersFollow && /^[ \t]*$/.test(gap);
    const after = membersFollow ? '\n' : closingFollows ? `\n${lineIndent(source, cls.startIndex)}` : '';
    const text = anchor.type === '{' ? `\n${method}${after}` : `\n\n${method}`;
    const length = closingFollows ? gap.length : 0;
    return { method: { offset: anchor.endIndex, length, text }, ...(reference.insert === undefined ? {} : { use: reference.insert }) };
  } finally {
    tree.delete();
  }
}

/** The innermost class declaration holding [offset]; none inside an anonymous class, which is no Testo class. */
function classAt(root: Node, offset: number): Node | undefined {
  let found: Node | undefined;
  const visit = (node: Node): void => {
    for (const child of node.namedChildren) {
      if (offset >= child.startIndex && offset <= child.endIndex) {
        if (child.type === 'class_declaration') {
          found = child;
        } else if (child.type === 'anonymous_class') {
          found = undefined;
          return;
        }
        visit(child);
      }
    }
  };
  visit(root);
  return found;
}

function isTesto(cls: Node, root: Node, rules: DiscoveryRules): boolean {
  const name = cls.childForFieldName('name');
  const declared = readDeclarationsOf(root).classes.find(
    (candidate) => candidate.name === name?.text && candidate.line === name.startPosition.row,
  );
  return declared !== undefined && isTestoClass(declared, rules);
}

/** IDEA's anchor among the children of the class body [body]. */
function anchorOf(body: Node, offset: number): Node {
  const members = body.children;
  const holding = members.find((member) => offset >= member.startIndex && offset < member.endIndex);
  let anchor: Node | undefined;
  if (holding !== undefined) {
    // A member that is no anchor (a trait `use`) leaves the caret to the fallback, as IDEA's sibling search does.
    anchor = ANCHORS.has(holding.type) ? holding : undefined;
  } else if (offset >= body.startIndex) {
    anchor = members.filter((member) => member.endIndex <= offset && ANCHORS.has(member.type)).at(-1);
  }
  if (anchor !== undefined && isDocblock(anchor)) {
    const end = anchor.endIndex;
    anchor = members.find((member) => member.startIndex >= end && member.type !== '}' && member.type !== 'comment');
  }
  return anchor ?? lastMember(body);
}

function isDocblock(node: Node): boolean {
  return node.type === 'comment' && node.text.startsWith('/**');
}

/** The last child before the closing brace: a member, or `{` in an empty class. */
function lastMember(body: Node): Node {
  const members = body.children.filter((member) => member.type !== '}');
  const last = members.at(-1);
  if (last === undefined) {
    throw new Error('A class body without its opening brace');
  }
  return last;
}

/** The indentation of the class's members: its first member's, else the class's own plus [indentUnit]. */
function memberIndent(source: string, cls: Node, body: Node, indentUnit: string): string {
  const first = body.namedChildren[0];
  return first === undefined ? lineIndent(source, cls.startIndex) + indentUnit : lineIndent(source, first.startIndex);
}

function lineIndent(source: string, offset: number): string {
  const start = source.lastIndexOf('\n', offset - 1) + 1;
  return /^[ \t]*/.exec(source.slice(start))?.[0] ?? '';
}
