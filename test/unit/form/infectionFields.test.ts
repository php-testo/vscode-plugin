import { describe, expect, it } from 'vitest';
import { infectionOptionEdit, infectionOptionRows, isInfectionOptionKey, type InfectionOptionsInput } from '../../../src/form/model/infectionFields';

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
