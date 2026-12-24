import { beforeAll, describe, expect, it } from 'vitest';
import type { Parser } from 'web-tree-sitter';
import { readDeclarations } from '../../src/discovery/declarations';
import { loadPhpParser } from '../../src/discovery/phpParser';
import { inTestBody, isTestoFile } from '../../src/discovery/testoFile';

let parser: Parser;

beforeAll(async () => {
  parser = await loadPhpParser({
    runtimeDirectory: 'node_modules/web-tree-sitter',
    grammar: 'node_modules/tree-sitter-php/tree-sitter-php.wasm',
  });
});

/** Whether completion at `<caret>` of [text] in the file [name] offers the Testo snippets. */
function offers(name: string, text: string): boolean {
  const offset = text.indexOf('<caret>');
  const source = text.replace('<caret>', '');
  return inTestBody(`/ws/tests/${name}`, source, offset, parser);
}

function testoFile(name: string, source: string): boolean {
  return isTestoFile(`/ws/tests/${name}`, readDeclarations(source, parser));
}

describe('isTestoFile (spec S8, assumption 2)', () => {
  it('takes a file named after the Test or TestBase rule, even with no class yet', () => {
    expect(testoFile('CalcTest.php', '<?php')).toBe(true);
    expect(testoFile('CalcTestBase.php', '<?php')).toBe(true);
    expect(testoFile('Calc.php', '<?php')).toBe(false);
  });

  it('takes a file holding a Testo class by its name, attribute or own test method, abstract included', () => {
    expect(testoFile('a.php', '<?php final class CalcTest {}')).toBe(true);
    expect(testoFile('a.php', '<?php #[\\Testo\\Test] final class Calc {}')).toBe(true);
    expect(testoFile('a.php', '<?php #[\\Testo\\Inline\\TestInline] final class Calc {}')).toBe(true);
    expect(testoFile('a.php', '<?php #[\\Testo\\Bridge\\Rector\\Testing\\TestRectorFixtures] final class Calc {}')).toBe(true);
    expect(testoFile('a.php', '<?php abstract class Calc { #[\\Testo\\Test] public function a(): void {} }')).toBe(true);
    expect(testoFile('a.php', '<?php final class Calc { #[\\Testo\\Bench] public function a(): void {} }')).toBe(true);
  });

  it('takes a file holding a Testo function, and not a plain class or function', () => {
    expect(testoFile('a.php', '<?php #[\\Testo\\Test] function a(): void {}')).toBe(true);
    expect(testoFile('a.php', '<?php final class Calc { public function testA(): void {} } function b(): void {}')).toBe(false);
  });
});

describe('inTestBody (spec S8, criteria 2, 3; live-template-context.txt)', () => {
  const testClass = (body: string, head = 'final class InBodyTest'): string => `<?php\n${head} {\n    ${body}\n}\n`;

  it('offers in a class body, and in a comment there', () => {
    expect(offers('InBodyTest.php', testClass('<caret>'))).toBe(true);
    expect(offers('InCommentTest.php', testClass('// <caret>'))).toBe(true);
  });

  it('offers nothing before the brace, in a method, in a string or a property value', () => {
    expect(offers('BeforeBraceTest.php', '<?php\nfinal class BeforeBraceTest <caret>\n{\n}\n')).toBe(false);
    expect(offers('InMethodTest.php', testClass('public function testA(): void { <caret> }'))).toBe(false);
    expect(offers('InStringTest.php', testClass("public const A = '<caret>';"))).toBe(false);
    expect(offers('InPropertyTest.php', testClass('private int $a = <caret>1;'))).toBe(false);
  });

  it('offers nothing in a file that is not a Testo file, nor in HTML around the PHP', () => {
    expect(offers('Service.php', testClass('<caret>', 'final class Service'))).toBe(false);
    expect(offers('html.php', '<div><caret></div>')).toBe(false);
  });

  it('offers with a prefix typed in the body, after a method and before the closing brace', () => {
    expect(offers('InBodyTest.php', testClass('tes<caret>'))).toBe(true);
    expect(offers('InBodyTest.php', testClass('public function testA(): void {}\n    tes<caret>'))).toBe(true);
    expect(offers('InBodyTest.php', '<?php\nfinal class InBodyTest {\n    public function testA(): void {}\ntes<caret>}\n')).toBe(true);
  });
});
