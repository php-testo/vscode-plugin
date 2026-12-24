import { beforeAll, describe, expect, it } from 'vitest';
import type { Parser } from 'web-tree-sitter';
import { groupNameProblems, type GroupNameProblem } from '../../src/discovery/groupNames';
import { loadPhpParser } from '../../src/discovery/phpParser';

// The texts of testo-plugin `src/main/resources/messages/TestoBundle.properties:152-156`.
const WITHOUT_NAMES = '#[Group] without names selects nothing';
const BLANK = 'Group name is blank';
const WHITESPACE = 'Group name has leading or trailing whitespace';
const EXCLUSION = 'Group name starts with "!" — the command line reads it as an exclusion, so the group cannot be selected with --group';
const COMMA = 'Group name contains a comma — the separator of the run configuration Group field; consider renaming';

let parser: Parser;

beforeAll(async () => {
  parser = await loadPhpParser({
    runtimeDirectory: 'node_modules/web-tree-sitter',
    grammar: 'node_modules/tree-sitter-php/tree-sitter-php.wasm',
  });
});

/** Each problem as the text it covers and its message, in source order. */
function problems(source: string): [string, string][] {
  return groupNameProblems(source, parser).map((problem: GroupNameProblem) => [source.slice(problem.start, problem.end), problem.message]);
}

function method(attribute: string, before = ''): string {
  return `<?php\n${before}class OrderTest {\n    ${attribute}\n    public function testOrder(): void {}\n}\n`;
}

describe('groupNameProblems: the name rules (spec S8, criterion 11; TestoGroupNameProblemsTest.kt)', () => {
  it('finds nothing in clean names', () => {
    expect(problems(method("#[\\Testo\\Filter\\Group('db', 'db-slow', 'db slow')]"))).toEqual([]);
  });

  it('reports a blank name, empty or spaces only', () => {
    expect(problems(method("#[\\Testo\\Filter\\Group('', '   ')]"))).toEqual([
      ["''", BLANK],
      ["'   '", BLANK],
    ]);
  });

  it('reports a name padded on either side', () => {
    expect(problems(method("#[\\Testo\\Filter\\Group(' db', 'db ')]"))).toEqual([
      ["' db'", WHITESPACE],
      ["'db '", WHITESPACE],
    ]);
  });

  it('reports a name read as an exclusion and a name with a comma', () => {
    expect(problems(method("#[\\Testo\\Filter\\Group('!slow', 'a,b')]"))).toEqual([
      ["'!slow'", EXCLUSION],
      ["'a,b'", COMMA],
    ]);
  });

  it('gives each literal only the first rule that applies, in IDEA order', () => {
    // ' !a,b' is padded, starts with "!" after the space and holds a comma: padding comes first.
    expect(problems(method("#[\\Testo\\Filter\\Group(' !a,b', '!a,b')]"))).toEqual([
      ["' !a,b'", WHITESPACE],
      ["'!a,b'", EXCLUSION],
    ]);
  });
});

describe('groupNameProblems: the attribute (spec S8, criteria 10, 11; TestoGroupNameInspectionPsiTest.kt)', () => {
  it('highlights the four suspicious literals of the IDEA test and leaves the clean one', () => {
    const source = method("#[\\Testo\\Filter\\Group(\n        'a,b',\n        '!slow',\n        '',\n        ' db',\n        'clean'\n    )]");
    expect(problems(source)).toEqual([
      ["'a,b'", COMMA],
      ["'!slow'", EXCLUSION],
      ["''", BLANK],
      ["' db'", WHITESPACE],
    ]);
  });

  it('reports a Group without names on its name, with or without parentheses', () => {
    expect(problems(method('#[\\Testo\\Filter\\Group]'))).toEqual([['\\Testo\\Filter\\Group', WITHOUT_NAMES]]);
    expect(problems(method('#[Group()]', 'use Testo\\Filter\\Group;\n'))).toEqual([['Group', WITHOUT_NAMES]]);
  });

  it('judges no constant and no other attribute', () => {
    expect(problems(method('#[\\Testo\\Filter\\Group(SomeClass::GROUP)]'))).toEqual([]);
    expect(problems(method("#[\\Testo\\Test('a,b')]"))).toEqual([]);
    expect(problems(method("#[Group('a,b')]", 'namespace App;\n'))).toEqual([]);
  });

  it('resolves the name through an alias, a grouped use and a namespace', () => {
    expect(problems(method("#[G('!x')]", 'use Testo\\Filter\\Group as G;\n'))).toEqual([["'!x'", EXCLUSION]]);
    expect(problems(method("#[Group('!x')]", 'use Testo\\Filter\\{Group, Other};\n'))).toEqual([["'!x'", EXCLUSION]]);
    expect(problems(method("#[Filter\\Group('!x')]", 'use Testo\\Filter;\n'))).toEqual([["'!x'", EXCLUSION]]);
    expect(problems(method("#[Group('!x')]", 'namespace Testo\\Filter;\n'))).toEqual([["'!x'", EXCLUSION]]);
  });

  it('judges a double-quoted literal, an interpolated one included, on its raw text between the quotes', () => {
    expect(problems(method('#[\\Testo\\Filter\\Group("!slow", "a,{$b}")]'))).toEqual([
      ['"!slow"', EXCLUSION],
      ['"a,{$b}"', COMMA],
    ]);
  });

  it('reads escapes raw, as IDEA does: "\\x20db" is not padded, \'\\\\!a\' does not start with "!"', () => {
    expect(problems(method('#[\\Testo\\Filter\\Group("\\x20db", \'\\\\!a\')]'))).toEqual([]);
  });

  it('judges a binary string on its text between the quotes, after the b prefix (review of 04b9a90)', () => {
    expect(problems(method("#[\\Testo\\Filter\\Group(b'!x', B\" x\")]"))).toEqual([
      ["b'!x'", EXCLUSION],
      ['B" x"', WHITESPACE],
    ]);
  });

  it('judges a heredoc and a nowdoc on their body (review of 04b9a90)', () => {
    const source = method("#[\\Testo\\Filter\\Group(<<<EOT\n!h\nEOT, <<<'N'\n n\nN)]");
    expect(problems(source)).toEqual([
      ['<<<EOT\n!h\nEOT', EXCLUSION],
      ["<<<'N'\n n\nN", WHITESPACE],
    ]);
  });

  it('strips the closing marker indentation from a heredoc and a nowdoc body, as PHP 7.3 does (review of 197f1b7)', () => {
    const attribute = [
      '#[\\Testo\\Filter\\Group(<<<EOT',
      '        slow',
      '        EOT, <<<\'N\'',
      '        fast',
      '        N, <<<EOT',
      '          padded',
      '        EOT, <<<\'N\'',
      '        !x',
      '      N)]',
    ].join('\n');
    expect(problems(method(attribute))).toEqual([
      ['<<<EOT\n          padded\n        EOT', WHITESPACE],
      ["<<<'N'\n        !x\n      N", WHITESPACE],
    ]);
  });

  it('checks a Group wherever an attribute can stand: a class, a function, a property', () => {
    const source = [
      '<?php',
      "#[\\Testo\\Filter\\Group('!c')]",
      'final class A {',
      "    #[\\Testo\\Filter\\Group('!p')]",
      '    public int $p = 0;',
      '}',
      "#[\\Testo\\Filter\\Group('!f')]",
      'function f(): void {}',
      '',
    ].join('\n');
    expect(problems(source).map(([text]) => text)).toEqual(["'!c'", "'!p'", "'!f'"]);
  });

  it('gives offsets a VS Code document reads, after a non-ASCII character on the line', () => {
    const source = method("/* ё */ #[\\Testo\\Filter\\Group('!x')]");
    const [problem] = groupNameProblems(source, parser);
    expect(problem?.start).toBe(source.indexOf("'!x'"));
    expect(problem?.end).toBe(source.indexOf("'!x'") + "'!x'".length);
  });
});

describe('groupNameProblems: @noinspection (spec S8, criterion 12; group-name-inspection.txt:12)', () => {
  const bad = "#[\\Testo\\Filter\\Group('!x')]";

  it('reports nothing for a declaration its docblock suppresses', () => {
    const source = `<?php\nclass OrderTest {\n    /** @noinspection TestoGroupNameInspection */\n    ${bad}\n    public function a(): void {}\n\n    ${bad}\n    public function b(): void {}\n}\n`;
    expect(problems(source)).toHaveLength(1);
    expect(source.slice(groupNameProblems(source, parser)[0]?.start)).toMatch(/^'!x'\)\]\n {4}public function b/);
  });

  it('reports nothing inside a class or a statement its docblock suppresses, with other ids on the line', () => {
    const inClass = `<?php\n/**\n * @noinspection PhpUnused, TestoGroupNameInspection\n */\nclass OrderTest {\n    ${bad}\n    public function a(): void {}\n}\n`;
    expect(problems(inClass)).toEqual([]);
    const statement = `<?php\n/** @noinspection TestoGroupNameInspection */\n$f = ${bad} function () {};\n`;
    expect(problems(statement)).toEqual([]);
  });

  it('reports nothing in a file its first docblock suppresses', () => {
    expect(problems(`<?php\n/** @noinspection TestoGroupNameInspection */\n\nnamespace App;\n\n${method(bad).slice(6)}`)).toEqual([]);
  });

  it('still reports under a plain comment, another inspection id, or a docblock that is not the first in the file', () => {
    expect(problems(method(bad, '// @noinspection TestoGroupNameInspection\n'))).toHaveLength(1);
    expect(problems(method(bad, '/** @noinspection PhpUnused */\n'))).toHaveLength(1);
    expect(problems(`<?php\nnamespace App;\n/** @noinspection TestoGroupNameInspection */\nfunction g(): void {}\n${method(bad).slice(6)}`)).toHaveLength(1);
  });
});
