import { describe, expect, it } from 'vitest';
import { fileMarks, lineActions, lineMenu, lineOfMenuArgument, MARK_STATUSES, markedLineNumbers, markedRun, parseHiddenStatuses } from '../../../src/testo/infection/editorMarks';
import type { Mutant } from '../../../src/testo/infection/model';

// Spec S9 criteria 23 and 24, from testo-plugin `TestoMutationEditorMarksPsiTest.kt:17` and `TestoMutationEditorMarks.kt`.
const CODE = '<?php\n\nreturn $a > 1;\n';
const AT = CODE.indexOf('$a > 1');

function mutant(overrides: Partial<Mutant>): Mutant {
  return { nodeId: 'm', file: '/app/A.php', mutatorClass: 'X', mutator: 'X', hash: 'h', finished: true, ...overrides };
}

const escaped = mutant({ nodeId: 'm1', mutator: 'GreaterThan', hash: 'h1', start: AT, end: AT + 5, status: 'escaped' });
const killed = mutant({ nodeId: 'm2', mutator: 'DecrementInteger', hash: 'h2', start: AT + 5, end: AT + 5, status: 'killed' });

describe('fileMarks (criterion 23)', () => {
  it('puts one mark on the line of both mutants, the escaped one first, and underlines the escaped code', () => {
    const marks = fileMarks([killed, escaped], Buffer.from(CODE), new Set());
    expect(marks.lines).toHaveLength(1);
    expect(marks.lines[0]?.line).toBe(2);
    expect(marks.lines[0]?.worst).toBe('escaped');
    expect(marks.lines[0]?.mutants.map((each) => each.mutator)).toEqual(['GreaterThan', 'DecrementInteger']);
    expect(marks.underlines).toHaveLength(1);
    const underline = marks.underlines[0];
    expect(underline?.start).toEqual({ line: 2, character: 7 });
    expect(underline?.end).toEqual({ line: 2, character: 13 });
    expect(CODE.split('\n')[2]?.slice(7, 13)).toBe('$a > 1');
  });

  it('leaves out the statuses the user hid, the underline with them', () => {
    const marks = fileMarks([killed, escaped], Buffer.from(CODE), new Set(['escaped']));
    expect(marks.lines[0]?.mutants.map((each) => each.mutator)).toEqual(['DecrementInteger']);
    expect(marks.lines[0]?.worst).toBe('killed');
    expect(marks.underlines).toEqual([]);
  });

  it('never hides a mutant without a status, which shows as running', () => {
    const running = mutant({ start: AT, end: AT, finished: false });
    const marks = fileMarks([running], Buffer.from(CODE), new Set(MARK_STATUSES));
    expect(marks.lines[0]?.worst).toBe('running');
  });

  it('orders a line by IDEA: escaped, timed out, error, syntax error, not covered, running, killed, by SA, skipped, ignored', () => {
    const statuses = ['ignored', 'skipped', 'killedBySa', 'killed', undefined, 'notCovered', 'syntaxError', 'error', 'timedOut'] as const;
    const mutants = statuses.map((status, index) => mutant({ nodeId: `n${String(index)}`, start: AT, end: AT, ...(status === undefined ? {} : { status }) }));
    const line = fileMarks(mutants, Buffer.from(CODE), new Set()).lines[0];
    expect(line?.mutants.map((each) => each.status ?? 'running')).toEqual([
      'timedOut', 'error', 'syntaxError', 'notCovered', 'running', 'killed', 'killedBySa', 'skipped', 'ignored',
    ]);
    expect(line?.worst).toBe('timedOut');
  });

  it('turns UTF-8 byte offsets into UTF-16 columns', () => {
    const code = '<?php\n$ы = "😀" . $a;\n';
    const bytes = Buffer.from(code, 'utf8');
    const start = bytes.indexOf('$a');
    const marks = fileMarks([mutant({ start, end: start + 1, status: 'escaped' })], bytes, new Set());
    expect(marks.underlines[0]?.start).toEqual({ line: 1, character: code.split('\n')[1]?.indexOf('$a') });
    expect(marks.underlines[0]?.end).toEqual({ line: 1, character: (code.split('\n')[1]?.indexOf('$a') ?? 0) + 2 });
  });

  it('skips a mutant without an offset or past the end of the file', () => {
    const marks = fileMarks([mutant({ status: 'escaped' }), mutant({ start: 999, status: 'escaped' })], Buffer.from(CODE), new Set());
    expect(marks.lines).toEqual([]);
    expect(marks.underlines).toEqual([]);
  });
});

describe('lineMenu (criterion 24)', () => {
  it('titles the line 1-based, lists the mutants worst first and offers their rerun', () => {
    const menu = lineMenu(2, [killed, escaped]);
    expect(menu.title).toBe('Mutants on Line 3');
    expect(menu.entries.map((each) => each.label)).toEqual(['Escaped · GreaterThan', 'Killed · DecrementInteger']);
    expect(menu.rerun).toBe('Rerun These Mutants (2)');
  });

  it('labels a mutant without a status as running', () => {
    expect(lineMenu(0, [mutant({ mutator: 'Plus', finished: false })]).entries[0]?.label).toBe('Running · Plus');
  });
});

describe('markedRun (criterion 23)', () => {
  const catalog = [{ dir: '/r/old', startedAt: 1 }, { dir: '/r/new', startedAt: 5 }, { dir: '/r/mid', startedAt: 3 }];

  it('marks the shown run, else the latest, and none while the switch is off', () => {
    expect(markedRun(true, '/r/old', catalog)).toBe('/r/old');
    expect(markedRun(true, undefined, catalog)).toBe('/r/new');
    expect(markedRun(true, undefined, [])).toBeUndefined();
    expect(markedRun(false, '/r/old', catalog)).toBeUndefined();
  });
});

describe('parseHiddenStatuses (criterion 23, kept across sessions)', () => {
  it('keeps the known statuses of a stored list and drops anything else', () => {
    expect([...parseHiddenStatuses(['escaped', 'nope', 3, 'killed'])]).toEqual(['escaped', 'killed']);
    expect([...parseHiddenStatuses('escaped')]).toEqual([]);
    expect([...parseHiddenStatuses(undefined)]).toEqual([]);
  });
});

describe('lineActions (criterion 24)', () => {
  it('reveals each mutant, reruns them all, and for one mutant offers Apply and Ignore where possible', () => {
    const one = lineActions('/r/1', 2, [escaped], { apply: true, ignore: true, rerun: true });
    expect(one.title).toBe('Mutants on Line 3');
    expect(one.actions.map((each) => [each.title, each.command, each.arguments])).toEqual([
      ['Escaped · GreaterThan', 'testo.mutations.revealMutant', ['/r/1', 'm1']],
      ['Rerun These Mutants (1)', 'testo.mutations.rerunLine', ['/r/1', ['m1']]],
      ['Apply Mutation', 'testo.mutations.applyMutant', ['/r/1', 'm1']],
      ['Ignore This Statement', 'testo.mutations.ignoreMutant', ['/r/1', 'm1']],
    ]);
  });

  it('offers no Apply or Ignore for two mutants, and no rerun while Infection runs', () => {
    const two = lineActions('/r/1', 2, [killed, escaped], { apply: true, ignore: true, rerun: false });
    expect(two.actions.map((each) => each.title)).toEqual(['Escaped · GreaterThan', 'Killed · DecrementInteger']);
  });
});

// Spec S18, criterion 10: the line-number menu offers «Mutants on This Line…» only on a marked line. VS Code numbers
// the lines it passes from 1 (`editorLineNumber`, and `{ lineNumber, uri }` as the command's argument).
describe('markedLineNumbers (spec S18, criterion 10)', () => {
  it('gives the line numbers the editor shows for the marked lines', () => {
    // The mutants sit on «return $a > 1;», the third line of CODE.
    expect(markedLineNumbers(fileMarks([killed, escaped], Buffer.from(CODE), new Set()))).toEqual([3]);
  });

  it('gives none for a file without marks', () => {
    expect(markedLineNumbers(undefined)).toEqual([]);
    expect(markedLineNumbers(fileMarks([escaped], Buffer.from(CODE), new Set(['escaped'])))).toEqual([]);
  });
});

describe('lineOfMenuArgument (spec S18, criterion 10)', () => {
  it('reads the 0-based line from the line-number menu argument', () => {
    expect(lineOfMenuArgument({ lineNumber: 3, uri: {} })).toBe(2);
  });

  it.each([undefined, null, 3, {}, { lineNumber: '3' }, { lineNumber: 0 }, { lineNumber: 1.5 }])('refuses %j', (argument) => {
    expect(lineOfMenuArgument(argument)).toBeUndefined();
  });
});
