import { describe, expect, it } from 'vitest';
import { mutantContext, mutantContexts, mutantEdit, snippetRange } from '../../../src/testo/infection/apply';
import type { Mutant } from '../../../src/testo/infection/model';

// Spec S9 criterion 20, from testo-plugin `TestoMutationApplyPsiTest.kt`.
const CODE = '<?php\n\nfunction f($a)\n{\n    return $a > 1;\n}\n';

function mutant(): Mutant {
  return {
    nodeId: 'm1',
    file: '/app/A.php',
    mutatorClass: 'Infection\\Mutator\\ConditionalBoundary\\GreaterThan',
    mutator: 'GreaterThan',
    hash: 'h1',
    status: 'escaped',
    finished: true,
    original: '{\n    return $a > 1;\n}\n',
    mutated: '{\n    return $a >= 1;\n}\n',
    firstLine: 4,
    lines: { first: 5, count: 1 },
  };
}

function edited(text: string, edit: { readonly start: number; readonly end: number; readonly replacement: string }): string {
  return text.slice(0, edit.start) + edit.replacement + text.slice(edit.end);
}

describe('snippetRange', () => {
  it('finds a snippet only where the file reads it', () => {
    const text = 'a\nb\nc';
    expect(snippetRange(text, 2, 'b\n')?.start).toBe(2);
    expect(snippetRange(text, 3, 'c\n')?.start).toBe(4);
    expect(snippetRange(text, 2, 'x\n')).toBeUndefined();
    expect(snippetRange(text, 9, 'b\n')).toBeUndefined();
  });
});

describe('mutantEdit (criterion 20)', () => {
  it('applies a mutant where the file still reads its snippet, and reverts it back', () => {
    const apply = mutantEdit(CODE, mutant(), 'apply');
    expect(apply).toBeDefined();
    expect(mutantEdit(CODE, mutant(), 'revert')).toBeUndefined();
    const applied = edited(CODE, apply ?? { start: 0, end: 0, replacement: '' });
    expect(applied).toBe(CODE.replace('$a > 1', '$a >= 1'));
    expect(apply?.line).toBe(5);

    expect(mutantEdit(applied, mutant(), 'apply')).toBeUndefined();
    const revert = mutantEdit(applied, mutant(), 'revert');
    expect(edited(applied, revert ?? { start: 0, end: 0, replacement: '' })).toBe(CODE);
  });

  it('is not offered once the snippet moved, or for a mutant without its code', () => {
    expect(mutantEdit(`\n${CODE}`, mutant(), 'apply')).toBeUndefined();
    const withoutCode = mutant();
    delete withoutCode.original;
    expect(mutantEdit(CODE, withoutCode, 'apply')).toBeUndefined();
    expect(mutantEdit(CODE, { ...mutant(), mutated: mutant().original ?? '' }, 'apply')).toBeUndefined();
  });

  it('keeps the line ends of a file saved with CRLF', () => {
    const crlf = CODE.replace(/\n/g, '\r\n');
    const apply = mutantEdit(crlf, mutant(), 'apply');
    expect(edited(crlf, apply ?? { start: 0, end: 0, replacement: '' })).toBe(crlf.replace('$a > 1', '$a >= 1'));
  });

  it('replaces a last line that has no newline without adding one', () => {
    const text = CODE.trimEnd();
    const apply = mutantEdit(text, mutant(), 'apply');
    expect(edited(text, apply ?? { start: 0, end: 0, replacement: '' })).toBe(text.replace('$a > 1', '$a >= 1'));
  });
});

describe('mutantContext (criterion 20: offered only where possible)', () => {
  it('names what the file allows: apply, revert, or neither', () => {
    expect(mutantContext(CODE, mutant())).toBe('testoMutant.apply');
    expect(mutantContext(CODE.replace('$a > 1', '$a >= 1'), mutant())).toBe('testoMutant.revert');
    expect(mutantContext(`\n${CODE}`, mutant())).toBe('testoMutant');
    expect(mutantContext(undefined, mutant())).toBe('testoMutant');
  });
});

// #508 review of S9.4, blocking 2: the view works out every row's context on each refresh, so each file is read once.
describe('mutantContexts (criterion 20, all rows of a refresh)', () => {
  const other = (): Mutant => ({ ...mutant(), nodeId: 'm2', hash: 'h2', file: '/app/B.php' });
  const unknown = (): Mutant => {
    const each: Mutant = { ...mutant(), nodeId: 'm3', hash: 'h3', file: '/app/C.php' };
    delete each.original;
    delete each.mutated;
    return each;
  };

  it('gives each mutant the context mutantContext gives it', () => {
    const texts = new Map([['/app/A.php', CODE], ['/app/B.php', CODE.replace('$a > 1', '$a >= 1')]]);
    const contexts = mutantContexts([mutant(), other(), unknown()], (file) => texts.get(file));
    expect([...contexts]).toEqual([['m1', 'testoMutant.apply'], ['m2', 'testoMutant.revert'], ['m3', 'testoMutant']]);
  });

  it('reads each file once, and not the file of a mutant whose code is not known yet', () => {
    const reads: string[] = [];
    const second: Mutant = { ...mutant(), nodeId: 'm4', hash: 'h4' };
    mutantContexts([mutant(), second, other(), unknown()], (file) => {
      reads.push(file);
      return CODE;
    });
    expect(reads).toEqual(['/app/A.php', '/app/B.php']);
  });
});
