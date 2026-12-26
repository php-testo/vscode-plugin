import { describe, expect, it } from 'vitest';
import { infectionOptionEdit, infectionOptionRows, infectionOptionsNote, isInfectionOptionKey, type InfectionOptionsInput } from '../../../src/form/model/infectionFields';

// Spec S17 criteria 2, 4, 5: the rows of «Infection Options» and what an edit writes. Labels are IDEA's
// (`B:284-293`, `KI:TestoMutationCell.kt:446-530`); the notes are the S11 form's (`fields.ts`).

const empty: InfectionOptionsInput = { values: {}, problems: {} };

describe('the rows of «Infection Options» (S17 criterion 2)', () => {
  it('shows Mutate, Git base and Threads, then the three flags under «Flags»', () => {
    const rows = infectionOptionRows(empty);
    expect(rows.map((row) => [row.key, row.label, row.control, row.section])).toEqual([
      ['infection.scope', 'Mutate', 'choice', undefined],
      ['infection.gitDiffBase', 'Git base', 'text', undefined],
      ['infection.threads', 'Threads', 'choice', undefined],
      ['infection.onlyCoveringTestCases', '--only-covering-test-cases', 'checkbox', 'Flags'],
      ['infection.withUncovered', '--with-uncovered', 'checkbox', 'Flags'],
      ['infection.timeoutsAsEscaped', '--with-timeouts', 'checkbox', 'Flags'],
    ]);
  });

  it('offers IDEA\'s scopes and threads, by their labels', () => {
    const [scope, , threads] = infectionOptionRows(empty);
    expect(scope?.choices).toEqual([
      { value: 'covered', label: 'Files this run covers' },
      { value: 'git-lines', label: 'Lines changed in git' },
      { value: 'all', label: 'Everything infection.json5 names' },
    ]);
    expect(threads?.choices).toEqual([
      { value: '', label: 'From infection.json5' },
      { value: 'max', label: 'All cores (max)' },
      { value: '1', label: '1' },
      { value: '2', label: '2' },
      { value: '4', label: '4' },
      { value: '8', label: '8' },
    ]);
  });

  it('has the S11 form\'s note of each field as its tooltip', () => {
    expect(infectionOptionRows(empty).map((row) => row.hint)).toEqual([
      '--filter with the files the run covers, --git-diff-lines, or no filter at all; Infection takes only one of them',
      '--git-diff-base for "Lines changed in git", e.g. origin/main; empty is Infection\'s default',
      '--threads=<n|max>; empty leaves it to infection.json5',
      'Run only the tests covering the mutated line',
      'Mutate uncovered code too',
      'Count timeouts as escaped',
    ]);
  });

  it('shows the folder\'s values, the defaults where it has none', () => {
    expect(infectionOptionRows(empty).map((row) => row.value)).toEqual(['covered', '', '', false, false, false]);
    const rows = infectionOptionRows({
      values: { 'infection.scope': 'git-lines', 'infection.gitDiffBase': 'origin/main', 'infection.threads': 'max', 'infection.withUncovered': true },
      problems: {},
    });
    expect(rows.map((row) => row.value)).toEqual(['git-lines', 'origin/main', 'max', false, true, false]);
  });

  it('adds a threads value outside the list after it', () => {
    const threads = infectionOptionRows({ values: { 'infection.threads': '16' }, problems: {} })[2];
    expect(threads?.value).toBe('16');
    expect(threads?.choices?.at(-1)).toEqual({ value: '16', label: '16' });
    expect(threads?.choices).toHaveLength(7);
  });

  it('keeps a refused edit as typed, with its reason', () => {
    const rows = infectionOptionRows({ values: { 'infection.threads': '4' }, problems: { 'infection.threads': { typed: 'many', reason: 'Threads is empty, max or a whole number from 1.' } } });
    expect(rows[2]).toMatchObject({ value: 'many', problem: 'Threads is empty, max or a whole number from 1.' });
    expect(rows[0]?.problem).toBeUndefined();
  });
});

describe('an edit in «Infection Options» (S17 criteria 4, 5)', () => {
  it('writes a scope, a threads value and a flag', () => {
    expect(infectionOptionEdit('infection.scope', 'all')).toEqual({ value: 'all' });
    expect(infectionOptionEdit('infection.threads', ' 3 ')).toEqual({ value: '3' });
    expect(infectionOptionEdit('infection.threads', 'max')).toEqual({ value: 'max' });
    expect(infectionOptionEdit('infection.withUncovered', true)).toEqual({ value: true });
  });

  it('writes «From infection.json5» as an empty threads value', () => {
    expect(infectionOptionEdit('infection.threads', '')).toEqual({ value: '' });
  });

  it('removes the key for an empty Git base', () => {
    expect(infectionOptionEdit('infection.gitDiffBase', '  ')).toEqual({ value: undefined });
    expect(infectionOptionEdit('infection.gitDiffBase', ' origin/main ')).toEqual({ value: 'origin/main' });
  });

  it('refuses a value the setting does not take, with the reason', () => {
    expect(infectionOptionEdit('infection.threads', '0')).toEqual({ reason: 'Threads is empty, max or a whole number from 1.' });
    expect(infectionOptionEdit('infection.threads', 'many')).toEqual({ reason: 'Threads is empty, max or a whole number from 1.' });
    expect(infectionOptionEdit('infection.scope', 'some')).toEqual({ reason: 'some is not one of covered, git-lines, all.' });
    expect(infectionOptionEdit('infection.withUncovered', 'yes')).toEqual({ reason: '--with-uncovered takes on or off.' });
    expect(infectionOptionEdit('infection.gitDiffBase', true)).toEqual({ reason: 'Git base takes a text.' });
  });

  it('knows its keys', () => {
    expect(isInfectionOptionKey('infection.threads')).toBe(true);
    expect(isInfectionOptionKey('infection.mutators')).toBe(false);
    expect(isInfectionOptionKey('php')).toBe(false);
  });
});

describe('a threads value the run does not take (lead, #683, from the #681 review)', () => {
  it('shows the folder\'s value with a problem, as the run uses infection.json5\'s threads instead', () => {
    const threads = infectionOptionRows({ values: { 'infection.threads': 'abc' }, problems: {} })[2];
    expect(threads?.value).toBe('abc');
    expect(threads?.problem).toBe('The run ignores «abc»: Threads is empty, max or a whole number from 1.');
  });

  it('marks a value that is not a text, as the reader drops it too (settings.json "threads": 4)', () => {
    const threads = infectionOptionRows({ values: { 'infection.threads': 4 }, problems: {} })[2];
    expect(threads?.problem).toBe('The run ignores «4»: Threads is empty, max or a whole number from 1.');
    expect(infectionOptionRows({ values: { 'infection.threads': null }, problems: {} })[2]?.problem).toBe('The run ignores «null»: Threads is empty, max or a whole number from 1.');
  });

  it('shows no problem for a value the run takes, spaces at its ends aside', () => {
    expect(infectionOptionRows({ values: { 'infection.threads': ' 16 ' }, problems: {} })[2]?.problem).toBeUndefined();
    expect(infectionOptionRows({ values: { 'infection.threads': '16' }, problems: {} })[2]?.problem).toBeUndefined();
    expect(infectionOptionRows(empty)[2]?.problem).toBeUndefined();
  });

  it('shows the refused edit\'s reason over it while one is kept', () => {
    const threads = infectionOptionRows({ values: { 'infection.threads': 'abc' }, problems: { 'infection.threads': { typed: '0', reason: 'refused' } } })[2];
    expect([threads?.value, threads?.problem]).toEqual(['0', 'refused']);
  });
});

describe('while a preset is active (S17 criterion 8)', () => {
  const preset: InfectionOptionsInput = {
    values: { 'infection.scope': 'all', 'infection.threads': '8', 'infection.withUncovered': true },
    problems: { 'infection.gitDiffBase': { typed: 'x y', reason: 'refused' } },
    preset: {
      name: 'Nightly',
      infection: {
        scope: 'git-lines',
        gitDiffBase: 'origin/main',
        threads: '16',
        onlyCoveringTestCases: true,
        withUncovered: false,
        timeoutsAsEscaped: true,
        mutators: '@default',
        staticAnalysisTool: '',
        options: [],
      },
    },
  };

  it('shows the preset\'s values, every row disabled, with no problem of the folder', () => {
    expect(infectionOptionRows(preset).map((row) => [row.key, row.value, row.disabled, row.problem])).toEqual([
      ['infection.scope', 'git-lines', true, undefined],
      ['infection.gitDiffBase', 'origin/main', true, undefined],
      ['infection.threads', '16', true, undefined],
      ['infection.onlyCoveringTestCases', true, true, undefined],
      ['infection.withUncovered', false, true, undefined],
      ['infection.timeoutsAsEscaped', true, true, undefined],
    ]);
  });

  it('offers the preset\'s threads value among the choices', () => {
    expect(infectionOptionRows(preset)[2]?.choices?.map((choice) => choice.value)).toEqual(['', 'max', '1', '2', '4', '8', '16']);
  });

  it('says which preset applies, in the spec\'s words', () => {
    expect(infectionOptionsNote(preset)).toBe('Preset «Nightly» is active: its Infection options apply. Edit them in Settings.');
  });

  it('has no note and enabled rows on «Default»', () => {
    expect(infectionOptionsNote(empty)).toBeUndefined();
    expect(infectionOptionRows(empty).some((row) => row.disabled !== undefined)).toBe(false);
  });
});
