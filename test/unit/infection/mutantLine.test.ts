import { describe, expect, it } from 'vitest';
import { mutantLine } from '../../../src/testo/infection/mutantLine';
import type { Mutant } from '../../../src/testo/infection/model';

// Spec S9 criterion 13 «line N» and risk «byte offsets are UTF-8 bytes» (`KI:TestoMutationModel.kt:403-418`): the line
// of a mutant comes from the text log once read, else from its byte offset in the local file.

function mutant(overrides: Partial<Mutant>): Mutant {
  return { nodeId: 'm', file: '/app/a.php', mutatorClass: 'Plus', mutator: 'Plus', hash: 'h', finished: true, ...overrides };
}

describe('the line of a mutant (spec S9, criterion 13)', () => {
  it('takes the first replaced line of the text log, 0-based', () => {
    expect(mutantLine(mutant({ lines: { first: 5, count: 1 }, start: 0 }), Buffer.from('a\nb\n'))).toBe(4);
  });

  it('counts the line ends before its UTF-8 byte offset when the text log has no line', () => {
    const text = Buffer.from('<?php\n// Привет\n$a + $b;\n', 'utf8');
    expect(mutantLine(mutant({ start: text.indexOf('$a') }), text)).toBe(2);
    expect(mutantLine(mutant({ start: 0 }), text)).toBe(0);
  });

  it('has no line without an offset, an unreadable file or an offset past its end', () => {
    expect(mutantLine(mutant({}), Buffer.from('a'))).toBeUndefined();
    expect(mutantLine(mutant({ start: 1 }), undefined)).toBeUndefined();
    expect(mutantLine(mutant({ start: 10 }), Buffer.from('a\nb'))).toBeUndefined();
  });
});
