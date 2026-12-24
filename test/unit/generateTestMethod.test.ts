import { beforeAll, describe, expect, it } from 'vitest';
import type { Parser } from 'web-tree-sitter';
import { loadPhpParser } from '../../src/discovery/phpParser';
import type { DiscoveryRules } from '../../src/discovery/testoRules';
import { generateTestMethod } from '../../src/testo/generateTestMethod';
import { countingParser } from './countingParser';

let parser: Parser;

beforeAll(async () => {
  parser = await loadPhpParser({
    runtimeDirectory: 'node_modules/web-tree-sitter',
    grammar: 'node_modules/tree-sitter-php/tree-sitter-php.wasm',
  });
});

/** The text after accepting the generated method at `<caret>` of [text], tab stops written as `$1`, or `undefined`. */
function generated(text: string): string | undefined {
  const offset = text.indexOf('<caret>');
  const source = text.replace('<caret>', '');
  const edit = generateTestMethod(source, offset, parser, '    ');
  if (edit === undefined) {
    return undefined;
  }
  const snippet = edit.method.text.replace('${1:Name}', '$1');
  const edits = [{ offset: edit.method.offset, length: edit.method.length, text: snippet }, ...(edit.use === undefined ? [] : [{ ...edit.use, length: 0 }])];
  return edits
    .sort((a, b) => b.offset - a.offset)
    .reduce((result, change) => result.slice(0, change.offset) + change.text + result.slice(change.offset + change.length), source);
}

const METHOD = '    #[Test]\n    public function test$1(): void\n    {\n    }\n';

describe('generateTestMethod (spec S8, criterion 9; TestoGenerateAndNewTestTest.kt, TestoGenerateMethodActionBase.kt)', () => {
  it('inserts after the method at the caret, formatted into the class body', () => {
    const text = '<?php\nnamespace App;\n\nuse Testo\\Test;\n\nfinal class CalcTest\n{\n    #[Test]\n    public function adds(): void {}<caret>\n}\n';
    expect(generated(text)).toBe(
      '<?php\nnamespace App;\n\nuse Testo\\Test;\n\nfinal class CalcTest\n{\n    #[Test]\n    public function adds(): void {}\n\n' + METHOD + '}\n',
    );
  });

  it('inserts after the member before a caret on a blank line between methods', () => {
    const text = '<?php\nuse Testo\\Test;\nfinal class CalcTest\n{\n    public function a(): void {}\n<caret>\n    public function b(): void {}\n}\n';
    expect(generated(text)).toBe(
      '<?php\nuse Testo\\Test;\nfinal class CalcTest\n{\n    public function a(): void {}\n\n' +
        METHOD.slice(0, -1) +
        '\n\n    public function b(): void {}\n}\n',
    );
  });

  it('inserts first for a caret right after the opening brace', () => {
    const text = '<?php\nuse Testo\\Test;\nfinal class CalcTest\n{<caret>\n    public function a(): void {}\n}\n';
    expect(generated(text)).toBe('<?php\nuse Testo\\Test;\nfinal class CalcTest\n{\n' + METHOD + '\n    public function a(): void {}\n}\n');
  });

  it('inserts after the element a docblock at the caret documents', () => {
    const text = '<?php\nuse Testo\\Test;\nfinal class CalcTest\n{\n    /** A <caret>doc. */\n    public function a(): void {}\n\n    public function b(): void {}\n}\n';
    expect(generated(text)).toBe(
      '<?php\nuse Testo\\Test;\nfinal class CalcTest\n{\n    /** A doc. */\n    public function a(): void {}\n\n' +
        METHOD.slice(0, -1) +
        '\n\n    public function b(): void {}\n}\n',
    );
  });

  it('inserts after a constant or a property group at the caret, and after a plain comment', () => {
    const constant = '<?php\nuse Testo\\Test;\nfinal class CalcTest\n{\n    const A = <caret>1;\n    public function a(): void {}\n}\n';
    expect(generated(constant)).toBe(
      '<?php\nuse Testo\\Test;\nfinal class CalcTest\n{\n    const A = 1;\n\n' + METHOD.slice(0, -1) + '\n    public function a(): void {}\n}\n',
    );
    const comment = '<?php\nuse Testo\\Test;\nfinal class CalcTest\n{\n    // note<caret>\n}\n';
    expect(generated(comment)).toBe('<?php\nuse Testo\\Test;\nfinal class CalcTest\n{\n    // note\n\n' + METHOD + '}\n');
  });

  it('inserts after the last member when the caret is in the class head', () => {
    const text = '<?php\nuse Testo\\Test;\nfinal class Calc<caret>Test\n{\n    public function a(): void {}\n\n    public function b(): void {}\n}\n';
    expect(generated(text)).toBe(
      '<?php\nuse Testo\\Test;\nfinal class CalcTest\n{\n    public function a(): void {}\n\n    public function b(): void {}\n\n' + METHOD + '}\n',
    );
  });

  it('is offered in an abstract base with a test method', () => {
    const text = '<?php\nuse Testo\\Test;\nabstract class Base\n{\n    #[Test]\n    public function a(): void {}<caret>\n}\n';
    expect(generated(text)).toContain('public function test$1(): void');
  });

  it('is not offered in a class that is not a Testo class, nor outside a class', () => {
    expect(generated('<?php\nnamespace App;\n\nfinal class Calculator\n{\n    public function add() {}<caret>\n}\n')).toBeUndefined();
    expect(generated('<?php\n<caret>\nfinal class CalcTest\n{\n}\n')).toBeUndefined();
  });

  it('is not offered in an anonymous class inside a Testo class', () => {
    const source = '<?php\nuse Testo\\Test;\nfinal class CalcTest\n{\n    #[Test]\n    public function testA(): void\n    {\n        $x = new class {\n            <caret>\n        };\n    }\n}\n';
    expect(generated(source)).toBeUndefined();
  });

  it('puts the closing brace of an empty one-line class body on its own line', () => {
    expect(generated('<?php\nuse Testo\\Test;\nfinal class CalcTest {<caret>}\n')).toBe('<?php\nuse Testo\\Test;\nfinal class CalcTest {\n' + METHOD + '}\n');
  });

  it('indents that closing brace as its class', () => {
    const source = '<?php\nnamespace App {\n    use Testo\\Test;\n    final class CalcTest {<caret>}\n}\n';
    const method = METHOD.replace(/^/gm, '    ').replace(/ {4}$/, '');
    expect(generated(source)).toBe('<?php\nnamespace App {\n    use Testo\\Test;\n    final class CalcTest {\n' + method + '    }\n}\n');
  });

  it('is not offered while a method body lacks its closing brace', () => {
    const source = '<?php\nuse Testo\\Test;\nfinal class CalcTest\n{\n    #[Test]\n    public function testA(): void\n    {\n<caret>\n}\n';
    expect(generated(source)).toBeUndefined();
  });

  it('adds the use of Testo\\Test when the file lacks it, else writes the fully qualified name', () => {
    const missing = '<?php\nnamespace App;\n\nfinal class CalcTest\n{<caret>\n}\n';
    expect(generated(missing)).toBe('<?php\nnamespace App;\n\nuse Testo\\Test;\n\nfinal class CalcTest\n{\n' + METHOD + '}\n');
    const declared = '<?php\n\ndeclare(strict_types=1);\n\nfinal class CalcTest\n{<caret>\n}\n';
    expect(generated(declared)).toBe('<?php\n\ndeclare(strict_types=1);\n\nuse Testo\\Test;\n\nfinal class CalcTest\n{\n' + METHOD + '}\n');
    const taken = '<?php\nnamespace App;\n\nuse Other\\Test;\n\nfinal class CalcTest\n{<caret>\n}\n';
    expect(generated(taken)).toContain('    #[\\Testo\\Test]\n');
  });

  it('puts the closing brace of a one-line class body holding a space on its own line', () => {
    expect(generated('<?php\nuse Testo\\Test;\nfinal class CalcTest { <caret>}\n')).toBe('<?php\nuse Testo\\Test;\nfinal class CalcTest {\n' + METHOD + '}\n');
  });

  it('takes the folder rules: a NamingConventionPlugin case not named …Test is offered', () => {
    const rules: DiscoveryRules = { convention: { caseSuffix: 'Case', testPrefix: 'check', allowPrivate: false } };
    const source = '<?php\nuse Testo\\Test;\nfinal class CalcCase\n{\n    public function checkSum(): void {}\n}\n';
    const offset = source.indexOf('{') + 1;
    expect(generateTestMethod(source, offset, parser, '    ')).toBeUndefined();
    expect(generateTestMethod(source, offset, parser, '    ', rules)).toBeDefined();
  });

  it('parses the file once per request', () => {
    const counting = countingParser(parser);
    const source = '<?php\nnamespace App;\nfinal class CalcTest\n{\n}\n';
    generateTestMethod(source, source.indexOf('{') + 1, counting.parser, '    ');
    expect(counting.parses()).toBe(1);
  });
});
