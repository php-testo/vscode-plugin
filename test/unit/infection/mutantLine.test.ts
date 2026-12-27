import { describe, expect, it } from 'vitest';
import { mutantColumn, mutantLine } from '../../../src/testo/infection/mutantLine';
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

// Spec S18 criterion 9: the column of `start` on the line Edit Source opens, in UTF-16 units of the file as saved at
// the run; 0 when `start` is unknown or on another line.
describe('the column of a mutant (spec S18, criterion 9)', () => {
  const text = Buffer.from('<?php\n$name = "Привет, мир" . $a + $b;\n', 'utf8');

  it('counts UTF-16 units from the line start to its UTF-8 byte offset, past multi-byte letters', () => {
    // `+` follows «$name = "Привет, мир" . $a »: 27 characters, while the line holds 36 bytes before it.
    expect(mutantColumn(mutant({ start: text.indexOf('+') }), text, 1)).toBe(27);
    expect(mutantColumn(mutant({ start: text.indexOf('$name') }), text, 1)).toBe(0);
  });

  it('counts a character outside the BMP as two units', () => {
    const emoji = Buffer.from('<?php\n$s = "😀"; $a + $b;\n', 'utf8');
    expect(mutantColumn(mutant({ start: emoji.indexOf('+') }), emoji, 1)).toBe(14);
  });

  it('is 0 when start is unknown, the file unreadable, or start on another line or past the end', () => {
    expect(mutantColumn(mutant({}), text, 1)).toBe(0);
    expect(mutantColumn(mutant({ start: 3 }), undefined, 1)).toBe(0);
    expect(mutantColumn(mutant({ start: 3 }), text, 1)).toBe(0);
    expect(mutantColumn(mutant({ start: text.indexOf('+') }), text, 0)).toBe(0);
    expect(mutantColumn(mutant({ start: 999 }), text, 1)).toBe(0);
  });

  it('reads the line of a CRLF file without its carriage return', () => {
    const crlf = Buffer.from('<?php\r\n$a + $b;\r\n', 'utf8');
    expect(mutantColumn(mutant({ start: crlf.indexOf('+') }), crlf, 1)).toBe(3);
  });
});
