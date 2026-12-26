import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { snippetDiff } from '../../../src/testo/infection/snippetDiff';
import { parseTextLog } from '../../../src/testo/infection/textLog';

// Spec S18 criterion 2: the snippet's diff, numbered from its first line, each changed pair with the part between its
// common start and end marked (IDEA's SimpleDiffRequest of the snippet, `KI:TestoMutationPanel.kt:308-331,369-373`).
// The snippets are the real ones of `retry.mutations.log`; the expected lines are that log's own `-` and `+` lines, at
// the line number its header names.

const LOG = parseTextLog(readFileSync('test/fixtures/infection/retry.mutations.log', 'utf8'));

function entry(hash: string): { readonly original: string; readonly mutated: string; readonly firstLine: number } {
  const found = LOG.get(hash);
  if (found?.firstLine === undefined) {
    throw new Error(`no snippet for ${hash}`);
  }
  return { original: found.original, mutated: found.mutated, firstLine: found.firstLine };
}

// 1) RetryPolicyRunInterceptor.php:80 [M] ReturnRemoval
const RETURN_REMOVAL = entry('7fef23dae843ecb8be780d94655a9f77');
// 2) RetryPolicyRunInterceptor.php:63 [M] GreaterThanNegotiation
const NEGOTIATION = entry('f271dba1172c7e28fa77cf930dc3b485');

const REMOVED_RETURN = '            return $result->withSummary($result->summary->merge($discarded));';

describe('the diff of a mutant\'s snippet (spec S18, criterion 2)', () => {
  it('numbers both sides from the snippet\'s first line and puts the changed pair at the line the log names', () => {
    const diff = snippetDiff(RETURN_REMOVAL.original, RETURN_REMOVAL.mutated, RETURN_REMOVAL.firstLine);
    expect(diff.unified.map((line) => [line.kind, line.original, line.mutated])).toEqual([
      ['same', 77, 77],
      ['same', 78, 78],
      ['same', 79, 79],
      ['removed', 80, undefined],
      ['added', undefined, 80],
      ['same', 81, 81],
      ['same', 82, 82],
      ['same', 83, 83],
    ]);
    expect(diff.unified[3]?.text).toBe(REMOVED_RETURN);
    expect(diff.unified[4]?.text).toBe('');
  });

  it('marks the part of each changed pair between their common start and end', () => {
    const diff = snippetDiff(NEGOTIATION.original, NEGOTIATION.mutated, NEGOTIATION.firstLine);
    const changed = diff.unified.filter((line) => line.kind !== 'same');
    expect(changed).toEqual([
      { kind: 'removed', text: '            if ($attempts > 0) {', original: 63, mark: { start: 26, end: 27 } },
      { kind: 'added', text: '            if ($attempts <= 0) {', mutated: 63, mark: { start: 26, end: 28 } },
    ]);
  });

  it('marks a whole line against an empty one', () => {
    const diff = snippetDiff(RETURN_REMOVAL.original, RETURN_REMOVAL.mutated, RETURN_REMOVAL.firstLine);
    expect(diff.unified[3]?.mark).toEqual({ start: 0, end: REMOVED_RETURN.length });
    expect(diff.unified[4]?.mark).toEqual({ start: 0, end: 0 });
  });

  it('pairs the sides row by row for Side by Side', () => {
    const diff = snippetDiff(NEGOTIATION.original, NEGOTIATION.mutated, NEGOTIATION.firstLine);
    expect(diff.sideBySide).toHaveLength(7);
    expect(diff.sideBySide[0]).toEqual({ original: { number: 60, text: '', kind: 'same' }, mutated: { number: 60, text: '', kind: 'same' } });
    expect(diff.sideBySide[3]).toEqual({
      original: { number: 63, text: '            if ($attempts > 0) {', kind: 'removed', mark: { start: 26, end: 27 } },
      mutated: { number: 63, text: '            if ($attempts <= 0) {', kind: 'added', mark: { start: 26, end: 28 } },
    });
  });

  it('leaves the other side empty where one side has more changed lines', () => {
    const diff = snippetDiff('a\nb\nc\n', 'a\nc\n', 10);
    expect(diff.sideBySide).toEqual([
      { original: { number: 10, text: 'a', kind: 'same' }, mutated: { number: 10, text: 'a', kind: 'same' } },
      { original: { number: 11, text: 'b', kind: 'removed' } },
      { original: { number: 12, text: 'c', kind: 'same' }, mutated: { number: 11, text: 'c', kind: 'same' } },
    ]);
    expect(diff.unified.map((line) => line.kind)).toEqual(['same', 'removed', 'same']);
  });

  it('numbers from 1 when the first line is not known', () => {
    expect(snippetDiff('x\n', 'y\n', undefined).unified.map((line) => [line.original, line.mutated])).toEqual([
      [1, undefined],
      [undefined, 1],
    ]);
  });

  it('reads CRLF snippets as their lines, without the carriage returns', () => {
    const crlf = snippetDiff(NEGOTIATION.original.replace(/\n/g, '\r\n'), NEGOTIATION.mutated.replace(/\n/g, '\r\n'), NEGOTIATION.firstLine);
    expect(crlf).toEqual(snippetDiff(NEGOTIATION.original, NEGOTIATION.mutated, NEGOTIATION.firstLine));
  });
});
