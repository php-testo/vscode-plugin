import { beforeAll, describe, expect, it } from 'vitest';
import type { Parser } from 'web-tree-sitter';
import { groupCompletionAt, type GroupCompletion } from '../../src/discovery/groupCompletion';
import { loadPhpParser } from '../../src/discovery/phpParser';

// Spec S20 criteria 10–12: group names offered inside a string literal argument of Testo's `#[Group]`
// (`\Testo\Filter\Group`, `string ...$names`), the names of the folder's test tree, sorted, less those already in
// that attribute; accepting one replaces the string's content.

let parser: Parser;

beforeAll(async () => {
  parser = await loadPhpParser({
    runtimeDirectory: 'node_modules/web-tree-sitter',
    grammar: 'node_modules/tree-sitter-php/tree-sitter-php.wasm',
  });
});

const KNOWN = ['slow', 'db', 'arithmetic', 'fast'];

/** The completion at `<caret>` of [text]. */
function at(text: string, known: readonly string[] = KNOWN): GroupCompletion | undefined {
  const offset = text.indexOf('<caret>');
  return groupCompletionAt(text.replace('<caret>', ''), offset, parser, known);
}

/** A test class file with [attribute] on a method, after [header] (namespace and imports). */
function file(attribute: string, header = 'use Testo\\Filter\\Group;\n'): string {
  return `<?php\n${header}final class CalcTest\n{\n    ${attribute}\n    public function adds(): void {}\n}\n`;
}

/** The offsets of the content of the string that holds `<caret>` in [text]: from after `from` up to `to`. */
function span(text: string, from: string, to: string): { readonly start: number; readonly end: number } {
  const plain = text.replace('<caret>', '');
  const start = plain.indexOf(from) + from.length;
  return { start, end: plain.indexOf(to, start) };
}

describe('group names inside #[Group] (spec S20, criterion 10)', () => {
  it('offers the tree\'s group names, sorted, in an empty positional string', () => {
    const text = file("#[Group('<caret>')]");
    expect(at(text)).toEqual({ names: ['arithmetic', 'db', 'fast', 'slow'], replace: span(text, "Group('", "'") });
  });

  it('offers them in a named argument', () => {
    const text = file("#[Group(names: '<caret>')]");
    expect(at(text)?.names).toEqual(['arithmetic', 'db', 'fast', 'slow']);
  });

  it('leaves out the names already in that attribute, but not the one being typed', () => {
    expect(at(file("#[Group('db', 'slow', 'fa<caret>')]"))?.names).toEqual(['arithmetic', 'fast']);
    expect(at(file("#[Group('db', 'fast<caret>')]"))?.names).toEqual(['arithmetic', 'fast', 'slow']);
  });

  it('keeps a name used by another attribute of the same method', () => {
    expect(at(file("#[Group('db')]\n    #[Group('<caret>')]"))?.names).toEqual(['arithmetic', 'db', 'fast', 'slow']);
  });

  it('works in a double-quoted string', () => {
    const text = file('#[Group("<caret>")]');
    expect(at(text)).toEqual({ names: ['arithmetic', 'db', 'fast', 'slow'], replace: span(text, 'Group("', '"') });
  });

  it('knows Testo\'s Group by its full name, an alias, a namespace import and in any case', () => {
    expect(at(file("#[\\Testo\\Filter\\Group('<caret>')]", ''))?.names).toHaveLength(4);
    expect(at(file("#[G('<caret>')]", 'use Testo\\Filter\\Group as G;\n'))?.names).toHaveLength(4);
    expect(at(file("#[Filter\\Group('<caret>')]", 'use Testo\\Filter;\n'))?.names).toHaveLength(4);
    expect(at(file("#[group('<caret>')]", 'use testo\\filter\\GROUP;\n'))?.names).toHaveLength(4);
    expect(at(file("#[Group('<caret>')]", 'namespace Testo\\Filter;\n'))?.names).toHaveLength(4);
  });

  it('works on a class, and in a namespace with braces', () => {
    const text = "<?php\nnamespace App\\Tests {\nuse Testo\\Filter\\Group;\n#[Group('<caret>')]\nfinal class CalcTest {}\n}\n";
    expect(at(text)?.names).toHaveLength(4);
  });

  it('offers nothing to add when every known name is in the attribute already', () => {
    expect(at(file("#[Group('db', '<caret>')]"), ['db'])).toEqual({ names: [], replace: span(file("#[Group('db', '<caret>')]"), "'db', '", "'") });
  });
});

describe('the range a name replaces (spec S20, criterion 11)', () => {
  it('is the whole content of the string, also past the caret, up to the closing quote', () => {
    const text = file("#[Group('fa<caret>st-ish')]");
    expect(at(text)?.replace).toEqual(span(text, "Group('", "'"));
  });
});

describe('no group names (spec S20, criterion 12)', () => {
  it('for a Group class of another namespace', () => {
    expect(at(file("#[Group('<caret>')]", 'use App\\Attribute\\Group;\n'))).toBeUndefined();
    expect(at(file("#[Group('<caret>')]", 'namespace App\\Tests;\n'))).toBeUndefined();
    expect(at(file("#[\\Group('<caret>')]", ''))).toBeUndefined();
  });

  it('with the caret outside a string literal', () => {
    expect(at(file("#[Group(<caret>'db')]"))).toBeUndefined();
    expect(at(file("#[Group('db'<caret>)]"))).toBeUndefined();
    expect(at(file("#[Group('db')]<caret>"))).toBeUndefined();
    expect(at(file("#[Group(<caret>)]"))).toBeUndefined();
  });

  it('in a string that is not an argument of the attribute', () => {
    expect(at(file("#[Group('db')]\n    public const X = '<caret>';"))).toBeUndefined();
    expect(at(file("#[Group(['<caret>'])]"))).toBeUndefined();
    expect(at('<?php\nuse Testo\\Filter\\Group;\n$group = new Group(\'<caret>\');\n')).toBeUndefined();
  });

  it('in a string with interpolation', () => {
    expect(at(file('#[Group("a$b<caret>")]'))).toBeUndefined();
  });
});
