import { beforeAll, describe, expect, it } from 'vitest';
import type { Parser } from 'web-tree-sitter';
import { loadPhpParser } from '../../../src/discovery/phpParser';
import type { MutantContext } from '../../../src/testo/infection/apply';
import { ignoreInsertion, withIgnored } from '../../../src/testo/infection/ignore';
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
  return insertion === undefined || insertion === 'ignored' ? undefined : code.slice(0, insertion.offset) + insertion.text + code.slice(insertion.offset);
}

describe('ignoreInsertion (criterion 21)', () => {
  it('puts the annotation above the mutant’s statement', () => {
    const code = '<?php\n\nfunction f($a)\n{\n    if ($a) {\n        return $a > 1;\n    }\n}\n';
    expect(ignored(code, mutantAt(6, '        return $a > 1;\n    }\n}\n'))).toBe(code.replace('        return', '        // @infection-ignore-all\n        return'));
  });

  // #508 review of S9.4, point 6: IDEA disables Ignore there (`KI:TestoMutationIgnore.kt:29-33`); the click says why.
  it('tells a statement already ignored apart instead of annotating it again', () => {
    const code = '<?php\n\nclass A\n{\n    // @infection-ignore-all\n    public function f($a) { return $a > 1; }\n}\n';
    expect(ignoreInsertion(code, mutantAt(6, '    public function f($a) { return $a > 1; }\n}\n'), parser)).toBe('ignored');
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

  // #508 review of S9.4, point 7: the parents PhpStorm reads as GroupStatement or PhpClass (`PS:PhpStormTestoPhp.kt:64-77`).
  it('gives the annotation to the method of an enum, not to the enum', () => {
    const code = '<?php\n\nenum Size\n{\n    public function f($a) { return $a > 1; }\n}\n';
    expect(ignored(code, mutantAt(5, '    public function f($a) { return $a > 1; }\n}\n'))).toBe(code.replace('    public', '    // @infection-ignore-all\n    public'));
  });

  it('gives the annotation to a statement of a switch case, not to the switch', () => {
    const code = '<?php\nfunction f($a, $b) {\n    switch ($b) {\n        case 1:\n            return $a > 1;\n    }\n}\n';
    expect(ignored(code, mutantAt(5, '            return $a > 1;\n    }\n}\n'))).toBe(code.replace('            return', '            // @infection-ignore-all\n            return'));
  });

  it('gives the annotation to a statement of a default case and of an alternative-syntax block', () => {
    const switchCode = '<?php\nfunction f($a, $b) {\n    switch ($b) {\n        default:\n            return $a > 1;\n    }\n}\n';
    expect(ignored(switchCode, mutantAt(5, '            return $a > 1;\n    }\n}\n'))).toBe(switchCode.replace('            return', '            // @infection-ignore-all\n            return'));
    const colon = '<?php\nif ($b):\n    $c = $a > 1;\nendif;\n';
    expect(ignored(colon, mutantAt(3, '    $c = $a > 1;\nendif;\n'))).toBe(colon.replace('    $c', '    // @infection-ignore-all\n    $c'));
  });

  it('keeps a tab indentation', () => {
    const code = '<?php\nfunction f($a) {\n\treturn $a > 1;\n}\n';
    expect(ignored(code, mutantAt(3, '\treturn $a > 1;\n}\n'))).toBe(code.replace('\treturn', '\t// @infection-ignore-all\n\treturn'));
  });

  it('puts the annotation above a statement that starts on an earlier line, with the snippet starting before it', () => {
    const code = '<?php\nfunction f($a) {\n    return $a\n        > 1;\n}\n';
    const mutant: Mutant = { ...mutantAt(2, 'function f($a) {\n    return $a\n        > 1;\n}\n'), lines: { first: 4, count: 1 } };
    expect(ignored(code, mutant)).toBe(code.replace('    return', '    // @infection-ignore-all\n    return'));
  });
});

// #564 (point 6 of the S9.4 review): IDEA disables Ignore on an annotated statement (`KI:TestoMutationIgnore.kt:29-33`),
// so the view needs to know it for every row, with one parse of each file.
describe('withIgnored (criterion 21)', () => {
  it('marks an Apply row whose statement is annotated, and leaves the others', () => {
    const code = '<?php\n\nclass A\n{\n    // @infection-ignore-all\n    public function f($a) { return $a > 1; }\n    public function g($a) { return $a > 1; }\n}\n';
    const annotated = { ...mutantAt(6, '    public function f($a) { return $a > 1; }\n'), nodeId: 'm1' };
    const free = { ...mutantAt(7, '    public function g($a) { return $a > 1; }\n'), nodeId: 'm2' };
    const reverted = { ...free, nodeId: 'm3' };
    const contexts = new Map<string, MutantContext>([['m1', 'testoMutant.apply'], ['m2', 'testoMutant.apply'], ['m3', 'testoMutant.revert']]);
    let reads = 0;
    const marked = withIgnored(contexts, [annotated, free, reverted], () => { reads++; return code; }, parser);
    expect([...marked]).toEqual([['m1', 'testoMutant.apply.ignored'], ['m2', 'testoMutant.apply'], ['m3', 'testoMutant.revert']]);
    expect(reads).toBe(1);
  });
});
