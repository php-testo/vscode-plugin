import { beforeAll, describe, expect, it } from 'vitest';
import type { Parser } from 'web-tree-sitter';
import { readDeclarations } from '../../src/discovery/declarations';
import { loadPhpParser } from '../../src/discovery/phpParser';
import { classAtLine, testableMethods } from '../../src/testo/newTest';

// Spec S8 criterion 8: the class «New Test for Class» works on, and the public methods it offers.
let parser: Parser;

beforeAll(async () => {
  parser = await loadPhpParser({ runtimeDirectory: 'node_modules/web-tree-sitter', grammar: 'node_modules/tree-sitter-php/tree-sitter-php.wasm' });
});

const SOURCE = [
  '<?php',
  'namespace App;',
  'interface Shape {}',
  'final class Calc',
  '{',
  '    public function __construct() {}',
  '    public function add(): int { return 1; }',
  '    function legacy() {}',
  '    public static function make(): self { return new self(); }',
  '    protected function helper() {}',
  '    private function secret() {}',
  '}',
  'final class Other {}',
].join('\n');

describe('New Test for Class (criterion 8)', () => {
  it('takes the class at the cursor line, and no interface', () => {
    const declarations = readDeclarations(SOURCE, parser);
    expect(classAtLine(declarations, 6)?.fqn).toBe('\\App\\Calc');
    expect(classAtLine(declarations, 12)?.fqn).toBe('\\App\\Other');
    expect(classAtLine(declarations, 2)).toBeUndefined();
    expect(classAtLine(declarations, 0)).toBeUndefined();
  });

  it('offers the public methods, static ones included, but no magic method', () => {
    const calc = readDeclarations(SOURCE, parser).classes.find((cls) => cls.name === 'Calc');
    expect(calc === undefined ? [] : testableMethods(calc)).toEqual(['add', 'legacy', 'make']);
  });
});
