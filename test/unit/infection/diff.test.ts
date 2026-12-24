import { describe, expect, it } from 'vitest';
import { mutantDiff } from '../../../src/testo/infection/diff';
import type { Mutant } from '../../../src/testo/infection/model';

// Spec S9 criterion 16 and open question 4: the whole file against the file with the snippet replaced while the file is
// unchanged since the run, so line numbers are real; the snippet alone, «from line N», once it changed. Titles: IDEA's
// «<mutator> · <file>» and its sides «Original», «Mutant» (`KI:TestoMutationPanel.kt:325-331`, `B:201-202`).

const FILE = ['<?php', '', 'function add($a, $b)', '{', '    return $a + $b;', '}', ''].join('\n');

function mutant(overrides: Partial<Mutant> = {}): Mutant {
  return {
    nodeId: 'm1',
    file: '/app/src/math.php',
    mutatorClass: 'Infection\\Mutator\\Arithmetic\\Plus',
    mutator: 'Plus',
    hash: 'abc',
    finished: true,
    status: 'escaped',
    original: '{\n    return $a + $b;\n}\n',
    mutated: '{\n    return $a - $b;\n}\n',
    firstLine: 4,
    ...overrides,
  };
}

/** [mutant] without [key], as before Infection told it. */
function without(value: Mutant, key: 'original' | 'mutated' | 'firstLine'): Mutant {
  const { original, mutated, firstLine, ...rest } = value;
  return {
    ...rest,
    ...(key === 'original' || original === undefined ? {} : { original }),
    ...(key === 'mutated' || mutated === undefined ? {} : { mutated }),
    ...(key === 'firstLine' || firstLine === undefined ? {} : { firstLine }),
  };
}

describe('the diff of a mutant (spec S9, criterion 16, Q4)', () => {
  it('compares the whole file with the file holding the mutation while the file is unchanged', () => {
    expect(mutantDiff(mutant(), { fileName: 'math.php', text: FILE, changed: false })).toEqual({
      title: 'Plus · math.php: Original ↔ Mutant',
      original: FILE,
      mutated: FILE.replace('$a + $b', '$a - $b'),
    });
  });

  it('keeps the file\'s CRLF line ends in the mutated side', () => {
    const crlf = FILE.replace(/\n/g, '\r\n');
    expect(mutantDiff(mutant(), { fileName: 'math.php', text: crlf, changed: false })?.mutated).toBe(crlf.replace('$a + $b', '$a - $b'));
  });

  it('shows the snippet alone from its line once the file changed', () => {
    expect(mutantDiff(mutant(), { fileName: 'math.php', text: FILE, changed: true })).toEqual({
      title: 'Plus · math.php: Original ↔ Mutant (from line 4)',
      original: '{\n    return $a + $b;\n}\n',
      mutated: '{\n    return $a - $b;\n}\n',
    });
  });

  it('shows the snippet alone when the file does not hold it at its line, or cannot be read', () => {
    const moved = `\n${FILE}`;
    expect(mutantDiff(mutant(), { fileName: 'math.php', text: moved, changed: false })?.title).toBe('Plus · math.php: Original ↔ Mutant (from line 4)');
    expect(mutantDiff(mutant(), { fileName: 'math.php', text: undefined, changed: false })?.original).toBe('{\n    return $a + $b;\n}\n');
  });

  it('names no line for a snippet from the first line or of an unknown line', () => {
    expect(mutantDiff(mutant({ firstLine: 1 }), { fileName: 'math.php', text: undefined, changed: false })?.title).toBe('Plus · math.php: Original ↔ Mutant');
    expect(mutantDiff(without(mutant(), 'firstLine'), { fileName: 'math.php', text: FILE, changed: false })?.title).toBe('Plus · math.php: Original ↔ Mutant');
  });

  it('has no diff before Infection gave the code of the mutant', () => {
    expect(mutantDiff(without(mutant(), 'original'), { fileName: 'math.php', text: FILE, changed: false })).toBeUndefined();
    expect(mutantDiff(without(mutant(), 'mutated'), { fileName: 'math.php', text: FILE, changed: false })).toBeUndefined();
  });
});
