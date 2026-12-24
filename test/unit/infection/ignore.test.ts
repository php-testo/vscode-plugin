import { beforeAll, describe, expect, it } from 'vitest';
import type { Parser } from 'web-tree-sitter';
import { loadPhpParser } from '../../../src/discovery/phpParser';
import { ignoreInsertion } from '../../../src/testo/infection/ignore';
import type { Mutant } from '../../../src/testo/infection/model';

// Spec S9 criterion 21, from testo-plugin `TestoMutationIgnorePsiTest.kt`.
let parser: Parser;

beforeAll(async () => {
  parser = await loadPhpParser({
    runtimeDirectory: 'node_modules/web-tree-sitter',
    grammar: 'node_modules/tree-sitter-php/tree-sitter-php.wasm',
  });
});

function mutantAt(line: number, original: string): Mutant {
  return {
    nodeId: 'm1',
    file: '/app/A.php',
    mutatorClass: 'Infection\\Mutator\\ConditionalBoundary\\GreaterThan',
    mutator: 'GreaterThan',
    hash: 'h1',
    status: 'escaped',
    finished: true,
    original,
    mutated: original.replace('> 1', '>= 1'),
    firstLine: line,
    lines: { first: line, count: 1 },
  };
}

function ignored(code: string, mutant: Mutant): string | undefined {
  const insertion = ignoreInsertion(code, mutant, parser);
  return insertion === undefined ? undefined : code.slice(0, insertion.offset) + insertion.text + code.slice(insertion.offset);
}

describe('ignoreInsertion (criterion 21)', () => {
  it('puts the annotation above the mutant’s statement', () => {
    const code = '<?php\n\nfunction f($a)\n{\n    if ($a) {\n        return $a > 1;\n    }\n}\n';
    expect(ignored(code, mutantAt(6, '        return $a > 1;\n    }\n}\n'))).toBe(code.replace('        return', '        // @infection-ignore-all\n        return'));
  });

  it('does not annotate a statement already ignored', () => {
    const code = '<?php\n\nclass A\n{\n    // @infection-ignore-all\n    public function f($a) { return $a > 1; }\n}\n';
    expect(ignoreInsertion(code, mutantAt(6, '    public function f($a) { return $a > 1; }\n}\n'), parser)).toBeUndefined();
  });

  it('gives the annotation to a member that shares its line with the mutation', () => {
    const code = '<?php\n\nclass A\n{\n    public function f($a) { return $a > 1; }\n}\n';
    expect(ignored(code, mutantAt(5, '    public function f($a) { return $a > 1; }\n}\n'))).toBe(code.replace('    public', '    // @infection-ignore-all\n    public'));
  });

  it('refuses a changed snippet', () => {
    const code = '<?php\nfunction f($a) {\n return $a > 2;\n}\n';
    expect(ignoreInsertion(code, mutantAt(3, ' return $a > 1;\n}\n'), parser)).toBeUndefined();
  });

  it('keeps the line ends of a file saved with CRLF', () => {
    const code = '<?php\r\nfunction f($a) {\r\n return $a > 1;\r\n}\r\n';
    expect(ignored(code, mutantAt(3, ' return $a > 1;\n}\n'))).toBe(code.replace(' return', ' // @infection-ignore-all\r\n return'));
  });
});
