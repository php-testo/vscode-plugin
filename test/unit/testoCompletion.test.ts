import { beforeAll, describe, expect, it } from 'vitest';
import type { Parser } from 'web-tree-sitter';
import { loadPhpParser } from '../../src/discovery/phpParser';
import type { DiscoveryRules } from '../../src/discovery/testoRules';
import { testoCompletions } from '../../src/testo/testoCompletion';
import { countingParser } from './countingParser';

let parser: Parser;

beforeAll(async () => {
  parser = await loadPhpParser({
    runtimeDirectory: 'node_modules/web-tree-sitter',
    grammar: 'node_modules/tree-sitter-php/tree-sitter-php.wasm',
  });
});

function completions(name: string, text: string): ReturnType<typeof testoCompletions> {
  const offset = text.indexOf('<caret>');
  return testoCompletions(`/ws/tests/${name}`, text.replace('<caret>', ''), offset, parser);
}

describe('testoCompletions (spec S8, criteria 2-5)', () => {
  it('offers test, data and bench with IDEA descriptions in a class body of a Testo file', () => {
    const items = completions('CalcTest.php', '<?php\nuse Testo\\Test;\nuse Testo\\Bench;\nfinal class CalcTest {\n    <caret>\n}\n');
    expect(items.map((item) => [item.label, item.description])).toEqual([
      ['test', 'Testo: Create a new test method'],
      ['data', 'Testo: Create a new data provider'],
      ['bench', 'Testo: Create a new bench method'],
    ]);
    expect(items.map((item) => item.snippet)).toEqual([
      '#[Test]\npublic function test${1}()\n{\n\t${2}\n}',
      'public static function ${1}(): iterable\n{\n\tyield ${2};\n}',
      '#[Bench(callables: [${3}])]\npublic function ${1}()\n{\n\t${2};\n}',
    ]);
    expect(items.every((item) => item.use === undefined)).toBe(true);
  });

  it('adds the use the attribute needs after the namespace, once per item', () => {
    const source = '<?php\nnamespace App;\n\nfinal class CalcTest {\n    <caret>\n}\n';
    const items = completions('CalcTest.php', source);
    const insertAt = '<?php\nnamespace App;'.length;
    expect(items.map((item) => item.use)).toEqual([
      { offset: insertAt, text: '\n\nuse Testo\\Test;' },
      undefined,
      { offset: insertAt, text: '\n\nuse Testo\\Bench;' },
    ]);
  });

  it('adds the use after the leading declare statements and a file docblock, never above them', () => {
    const declared = '<?php\n\ndeclare(strict_types=1);\n\nfinal class CalcTest\n{\n    <caret>\n}\n';
    expect(completions('CalcTest.php', declared)[0]?.use).toEqual({ offset: '<?php\n\ndeclare(strict_types=1);'.length, text: '\n\nuse Testo\\Test;' });
    const header = '<?php\n/**\n * Header\n */\n\ndeclare(strict_types=1);\ndeclare(ticks=1);\n\nfinal class CalcTest\n{\n    <caret>\n}\n';
    expect(completions('CalcTest.php', header)[0]?.use?.offset).toBe(header.indexOf('declare(ticks=1);') + 'declare(ticks=1);'.length);
    const docblock = '<?php\n\n/** @noinspection PhpUnused */\n\nfinal class CalcTest\n{\n    <caret>\n}\n';
    expect(completions('CalcTest.php', docblock)[0]?.use?.offset).toBe('<?php\n\n/** @noinspection PhpUnused */'.length);
  });

  it('keeps the docblock of the class next to the class', () => {
    const source = '<?php\n\n/** The calculator tests. */\nfinal class CalcTest\n{\n    <caret>\n}\n';
    expect(completions('CalcTest.php', source)[0]?.use?.offset).toBe('<?php'.length);
  });

  it('writes the fully qualified attribute when its short name is taken', () => {
    const items = completions('CalcTest.php', '<?php\nuse Other\\Test;\nfinal class CalcTest {\n    <caret>\n}\n');
    expect(items[0]?.snippet.startsWith('#[\\Testo\\Test]\n')).toBe(true);
    expect(items[0]?.use).toBeUndefined();
  });

  it('offers nothing outside a class body of a Testo file', () => {
    expect(completions('Service.php', '<?php\nfinal class Service {\n    <caret>\n}\n')).toEqual([]);
    expect(completions('CalcTest.php', '<?php\nfinal class CalcTest {\n    public function testA(): void { <caret> }\n}\n')).toEqual([]);
  });

  it('takes the folder rules: a NamingConventionPlugin case not named …Test gets the items', () => {
    const rules: DiscoveryRules = { convention: { caseSuffix: 'Case', testPrefix: 'check', allowPrivate: false } };
    const text = '<?php\nfinal class CalcCase {\n    public function checkSum(): void {}\n    <caret>\n}\n';
    const offset = text.indexOf('<caret>');
    const source = text.replace('<caret>', '');
    expect(testoCompletions('/ws/tests/Calc.php', source, offset, parser)).toEqual([]);
    const items = testoCompletions('/ws/tests/Calc.php', source, offset, parser, rules);
    expect(items.map((item) => item.label)).toEqual(['test', 'data', 'bench']);
  });

  it('parses the file once per request', () => {
    const counting = countingParser(parser);
    const text = '<?php\nnamespace App;\nfinal class CalcTest {\n    <caret>\n}\n';
    testoCompletions('/ws/tests/CalcTest.php', text.replace('<caret>', ''), text.indexOf('<caret>'), counting.parser);
    expect(counting.parses()).toBe(1);
  });
});
