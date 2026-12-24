import { beforeAll, describe, expect, it } from 'vitest';
import type { Parser } from 'web-tree-sitter';
import { importScopeAt } from '../../src/discovery/importScope';
import { loadPhpParser } from '../../src/discovery/phpParser';
import { attributeImport, snippetItems } from '../../src/testo/templates';

let parser: Parser;

beforeAll(async () => {
  parser = await loadPhpParser({
    runtimeDirectory: 'node_modules/web-tree-sitter',
    grammar: 'node_modules/tree-sitter-php/tree-sitter-php.wasm',
  });
});

/** [text] with `<caret>` removed, after accepting an item that needs [fqn]; `@` marks where the attribute name goes. */
function accept(text: string, fqn: string): { source: string; name: string } {
  const offset = text.indexOf('<caret>');
  const source = text.replace('<caret>', '');
  const result = attributeImport(importScopeAt(source, parser, offset), fqn);
  if (result.insert === undefined) {
    return { source, name: result.name };
  }
  const { offset: at, text: inserted } = result.insert;
  return { source: source.slice(0, at) + inserted + source.slice(at), name: result.name };
}

describe('snippetItems (spec S8, criteria 2, 4)', () => {
  it('describes the three items as IDEA does', () => {
    expect(snippetItems.map((item) => [item.label, item.description])).toEqual([
      ['test', 'Testo: Create a new test method'],
      ['data', 'Testo: Create a new data provider'],
      ['bench', 'Testo: Create a new bench method'],
    ]);
  });

  it('writes the test, data and bench bodies with tab stops for the name and the body', () => {
    const [test, data, bench] = snippetItems;
    expect(test?.body('Test')).toBe('#[Test]\npublic function test${1}()\n{\n\t${2}\n}');
    expect(data?.body('Test')).toBe('public static function ${1}(): iterable\n{\n\tyield ${2};\n}');
    expect(bench?.body('Bench')).toBe('#[Bench(callables: [${3}])]\npublic function ${1}()\n{\n\t${2};\n}');
  });

  it('writes the attribute name it is given', () => {
    expect(snippetItems[0]?.body('\\Testo\\Test')).toBe('#[\\Testo\\Test]\npublic function test${1}()\n{\n\t${2}\n}');
  });

  it('needs Testo\\Test for test, nothing for data and Testo\\Bench for bench', () => {
    expect(snippetItems.map((item) => item.attribute)).toEqual(['\\Testo\\Test', undefined, '\\Testo\\Bench']);
  });
});

describe('attributeImport (spec S8, criterion 5)', () => {
  it('adds the use after the last top-level use', () => {
    const text = '<?php\n\nnamespace App\\Tests;\n\nuse App\\Calc;\nuse App\\Money;\n\nfinal class CalcTest\n{\n    <caret>\n}\n';
    expect(accept(text, '\\Testo\\Test')).toEqual({
      source: '<?php\n\nnamespace App\\Tests;\n\nuse App\\Calc;\nuse App\\Money;\nuse Testo\\Test;\n\nfinal class CalcTest\n{\n    \n}\n',
      name: 'Test',
    });
  });

  it('adds the use after the namespace statement when there is no use', () => {
    const text = '<?php\n\nnamespace App\\Tests;\n\nfinal class CalcTest\n{\n    <caret>\n}\n';
    expect(accept(text, '\\Testo\\Bench').source).toBe(
      '<?php\n\nnamespace App\\Tests;\n\nuse Testo\\Bench;\n\nfinal class CalcTest\n{\n    \n}\n',
    );
  });

  it('adds the use after <?php when there is no namespace', () => {
    const text = '<?php\n\nfinal class CalcTest\n{\n    <caret>\n}\n';
    expect(accept(text, '\\Testo\\Test').source).toBe('<?php\n\nuse Testo\\Test;\n\nfinal class CalcTest\n{\n    \n}\n');
  });

  it('adds nothing when the class is imported, and writes its alias', () => {
    const text = '<?php\n\nuse Testo\\Test;\n\nfinal class CalcTest\n{\n    <caret>\n}\n';
    expect(accept(text, '\\Testo\\Test')).toEqual({ source: text.replace('<caret>', ''), name: 'Test' });
    const aliased = '<?php\n\nuse Testo\\Test as T;\n\nfinal class CalcTest\n{\n    <caret>\n}\n';
    expect(accept(aliased, '\\Testo\\Test')).toEqual({ source: aliased.replace('<caret>', ''), name: 'T' });
  });

  it('finds an import in a group use and ignores case', () => {
    const text = '<?php\n\nuse testo\\{test, Bench};\n\nfinal class CalcTest\n{\n    <caret>\n}\n';
    expect(accept(text, '\\Testo\\Test').name).toBe('test');
    expect(accept(text, '\\Testo\\Bench').name).toBe('Bench');
  });

  it('writes the FQN when another import takes the short name', () => {
    const text = '<?php\n\nuse PHPUnit\\Framework\\Attributes\\Test;\n\nfinal class CalcTest\n{\n    <caret>\n}\n';
    expect(accept(text, '\\Testo\\Test')).toEqual({ source: text.replace('<caret>', ''), name: '\\Testo\\Test' });
  });

  it('writes the FQN when a class of the namespace takes the short name', () => {
    const text = '<?php\n\nnamespace App;\n\nclass Bench {}\n\nfinal class CalcTest\n{\n    <caret>\n}\n';
    expect(accept(text, '\\Testo\\Bench')).toEqual({ source: text.replace('<caret>', ''), name: '\\Testo\\Bench' });
  });

  it('uses the namespace block that holds the caret', () => {
    const text =
      '<?php\n\nnamespace A {\n    use Testo\\Test;\n}\n\nnamespace B {\n    final class CalcTest\n    {\n        <caret>\n    }\n}\n';
    expect(accept(text, '\\Testo\\Test')).toEqual({
      source:
        '<?php\n\nnamespace A {\n    use Testo\\Test;\n}\n\nnamespace B {\n\nuse Testo\\Test;\n    final class CalcTest\n    {\n        \n    }\n}\n',
      name: 'Test',
    });
  });

  it('ignores function and constant imports', () => {
    const text = '<?php\n\nuse function Foo\\Test;\n\nfinal class CalcTest\n{\n    <caret>\n}\n';
    expect(accept(text, '\\Testo\\Test').source).toBe(
      '<?php\n\nuse function Foo\\Test;\nuse Testo\\Test;\n\nfinal class CalcTest\n{\n    \n}\n',
    );
    const grouped = '<?php\n\nuse Foo\\{function Test, Bar};\nuse const Foo\\{Bench};\n\nfinal class CalcTest\n{\n    <caret>\n}\n';
    expect(accept(grouped, '\\Testo\\Test').name).toBe('Test');
    expect(accept(grouped, '\\Testo\\Bench').name).toBe('Bench');
  });
});
