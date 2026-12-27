import { beforeAll, describe, expect, it } from 'vitest';
import type { Parser } from 'web-tree-sitter';
import { attributeMethodsAt, methodDefinitionAt } from '../../src/discovery/attributeMethods';
import { readDeclarations } from '../../src/discovery/declarations';
import { loadPhpParser } from '../../src/discovery/phpParser';
import { symbolsOf, type SymbolTable } from '../../src/discovery/symbols';

// Spec S24, criteria 1-3: method names inside the method string of Testo's `#[Covers]`.

let parser: Parser;
let symbols: SymbolTable;

const CLASSES: Readonly<Record<string, string>> = {
  '/ws/src/Base.php': `<?php
namespace App;

abstract class Base
{
    public function grade(): string { return ''; }

    protected function baseOnly(): void {}
}
`,
  '/ws/src/Helps.php': `<?php
namespace App;

trait Helps
{
    private function help(): void {}
}
`,
  '/ws/src/Grader.php': `<?php
namespace App;

final class Grader extends Base
{
    use Helps;

    public function grade(): string { return 'pass'; }

    public static function create(): self { return new self(); }
}
`,
  '/ws/src/Shapes.php': `<?php
namespace App\\Geometry;

interface Named
{
    public function name(): string;
}

interface Shape extends Named
{
    public function area(): float;
}
`,
  '/ws/src/Status.php': `<?php
namespace App;

enum Status: string
{
    use Helps;

    case Open = 'open';

    public function label(): string { return 'Open'; }
}
`,
};

beforeAll(async () => {
  parser = await loadPhpParser({
    runtimeDirectory: 'node_modules/web-tree-sitter',
    grammar: 'node_modules/tree-sitter-php/tree-sitter-php.wasm',
  });
  symbols = symbolsOf(Object.entries(CLASSES).map(([path, source]) => [path, readDeclarations(source, parser)] as const));
});

/** A test file with [attribute] on a method; `<caret>` marks the offset. */
function testFile(attribute: string, header = 'use App\\Grader;\nuse App\\Status;\nuse App\\Geometry\\Shape;\nuse Testo\\Codecov\\Covers;'): { source: string; offset: number } {
  const text = `<?php
namespace Tests;

${header}

final class GraderTest
{
    ${attribute}
    public function grades(): void {}
}
`;
  return { source: text.replace('<caret>', ''), offset: text.indexOf('<caret>') };
}

function namesAt(attribute: string, header?: string): string[] | undefined {
  const { source, offset } = testFile(attribute, header);
  return attributeMethodsAt(source, offset, parser, symbols)?.methods.map((method) => method.name);
}

describe('attributeMethodsAt: #[Covers] (spec S24, criteria 1, 3)', () => {
  it('offers the methods of a class, its traits and its parent, once each, sorted', () => {
    // Grader declares grade and create, takes help from Helps, and baseOnly from Base; Base::grade is overridden.
    expect(namesAt("#[Covers(Grader::class, '<caret>')]")).toEqual(['baseOnly', 'create', 'grade', 'help']);
  });

  it('gives the string content as the range a picked name replaces', () => {
    const { source, offset } = testFile("#[Covers(Grader::class, 'gr<caret>ade')]");
    const found = attributeMethodsAt(source, offset, parser, symbols);
    expect(found?.replace).toEqual({ start: source.indexOf("'grade'") + 1, end: source.indexOf("'grade'") + 6 });
  });

  it('takes the method argument by name, and a double-quoted string', () => {
    expect(namesAt('#[Covers(classOrFunction: Grader::class, method: "<caret>")]')).toEqual(['baseOnly', 'create', 'grade', 'help']);
  });

  it('offers the methods of a trait, an enum and an interface with the interfaces it extends', () => {
    expect(namesAt("#[Covers(\\App\\Helps::class, '<caret>')]")).toEqual(['help']);
    expect(namesAt("#[Covers(Status::class, '<caret>')]")).toEqual(['help', 'label']);
    expect(namesAt("#[Covers(Shape::class, '<caret>')]")).toEqual(['area', 'name']);
  });

  it('resolves an aliased import and a fully qualified attribute name', () => {
    expect(namesAt("#[\\Testo\\Codecov\\Covers(G::class, '<caret>')]", 'use App\\Grader as G;')).toEqual(['baseOnly', 'create', 'grade', 'help']);
  });

  it('offers nothing for a class the index does not hold, a string class argument, or another attribute', () => {
    expect(namesAt("#[Covers(Missing::class, '<caret>')]")).toBeUndefined();
    expect(namesAt("#[Covers('App\\\\Grader', '<caret>')]")).toBeUndefined();
    expect(namesAt("#[Covers(Grader::class, '<caret>')]", 'use App\\Grader;\nuse Other\\Covers;')).toBeUndefined();
  });

  it('offers nothing in the class argument or outside a string', () => {
    expect(namesAt("#[Covers(Grader::class<caret>, 'grade')]")).toBeUndefined();
    expect(namesAt("#[Covers('<caret>')]")).toBeUndefined();
  });
});

describe('methodDefinitionAt: #[Covers] (spec S24, criteria 2, 3)', () => {
  function definitionAt(attribute: string): { name: string; file: string; line: number; column: number } | undefined {
    const { source, offset } = testFile(attribute);
    return methodDefinitionAt(source, offset, parser, symbols);
  }

  it('goes to the name line of the method in the class or trait that declares it', () => {
    // Zero-based lines and columns of the name in the sources above.
    expect(definitionAt("#[Covers(Grader::class, 'gra<caret>de')]")).toEqual({ name: 'grade', file: '/ws/src/Grader.php', line: 7, column: 20 });
    expect(definitionAt("#[Covers(Grader::class, 'HE<caret>LP')]")).toEqual({ name: 'help', file: '/ws/src/Helps.php', line: 5, column: 21 });
    expect(definitionAt("#[Covers(Grader::class, 'base<caret>Only')]")).toEqual({ name: 'baseOnly', file: '/ws/src/Base.php', line: 7, column: 23 });
  });

  it('gives no definition for a method the class does not have, or a class the index does not hold', () => {
    expect(definitionAt("#[Covers(Grader::class, 'no<caret>pe')]")).toBeUndefined();
    expect(definitionAt("#[Covers(Missing::class, 'gra<caret>de')]")).toBeUndefined();
  });
});
