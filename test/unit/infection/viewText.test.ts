import { describe, expect, it } from 'vitest';
import { MutationRun, type MutantStatus } from '../../../src/testo/infection/model';
import { failedSummary, mutantTooltip, pickerOrder, pickerText, summaryText } from '../../../src/testo/infection/viewText';

// Spec S9 criteria 12, 14, 15 with `KI:TestoMutationPanel.kt:270-290,677-686`, `KI:TestoMutationCell.kt:436-444`
// and `TestoBundle.properties:197-200,224,229-230`.

function run(statuses: readonly (MutantStatus | undefined)[], expected = 0): MutationRun {
  const result = new MutationRun();
  result.expected = expected;
  result.files.push({
    nodeId: 'f',
    name: 'A.php',
    path: '/app/A.php',
    mutants: statuses.map((status, index) => ({
      nodeId: String(index),
      file: '/app/A.php',
      mutatorClass: 'Plus',
      mutator: 'Plus',
      hash: String(index),
      ...(status === undefined ? {} : { status }),
      finished: status !== undefined,
    })),
  });
  return result;
}

describe('the Mutations view message (spec S9, criteria 12, 14)', () => {
  it('gives the score with covered MSI, escaped, done of total and whole seconds', () => {
    expect(summaryText(run(['killed', 'escaped', 'notCovered', 'killed']), 12_900)).toBe(
      'MSI 50%  ·  covered 66%  ·  1 escaped  ·  4 of 4  ·  12s',
    );
  });

  it('gives done of total before any score, the total being the announced count when larger', () => {
    expect(summaryText(run([undefined, undefined], 10), 3_000)).toBe('0 of 10 mutants  ·  3s');
    expect(summaryText(run([undefined, undefined], 10), undefined)).toBe('0 of 10 mutants');
  });

  it('gives a failed run its first line, then where the output is and that it is not kept', () => {
    expect(failedSummary('Infection exited with code 1 before mutating anything.\nmore', true, true)).toBe(
      'Mutation testing failed: Infection exited with code 1 before mutating anything. Show Output opens it. The run is not kept in the history.',
    );
    expect(failedSummary('Project tests must be in a passing state:', false, false)).toBe(
      'Mutation testing failed: Project tests must be in a passing state.',
    );
  });
});

describe('«Select Mutation Run…» (spec S9, criterion 15)', () => {
  it('describes a run by its Testo run, verdict, MSI or progress, escaped count and elapsed time', () => {
    expect(pickerText({ testoRun: 'All tests', verdict: 'Passed', msi: 94, finished: 19, mutants: 19, escaped: 1, elapsedMs: 4_250 })).toBe(
      'All tests  ·  Passed  ·  MSI 94%  ·  1 escaped  ·  4.25 sec',
    );
    expect(pickerText({ testoRun: 'CalcTest', finished: 3, mutants: 10, escaped: 0, elapsedMs: 61_000, running: true })).toBe(
      'CalcTest  ·  Mutants 3/10  ·  1 min 01 sec',
    );
  });

  it('lists pinned runs first, then the others newest first', () => {
    const runs = [
      { dir: 'a', startedAt: 1 },
      { dir: 'b', startedAt: 3 },
      { dir: 'c', startedAt: 2 },
      { dir: 'd', startedAt: 4 },
    ];
    expect(pickerOrder(runs, new Set(['c', 'a'])).map((each) => each.dir)).toEqual(['c', 'a', 'd', 'b']);
  });
});

describe('a mutant’s tooltip (spec S9, criterion 16; KI:TestoMutationPanel.kt:390-414)', () => {
  const mutant = {
    nodeId: '1',
    file: '/app/src/Calc.php',
    mutatorClass: 'Infection\\Mutator\\Arithmetic\\Plus',
    mutator: 'Plus',
    hash: 'c0ffee',
    status: 'killed' as const,
    previousStatus: 'escaped' as const,
    finished: true,
    durationMs: 120,
  };

  it('holds mutator, status, the status before the rerun, place, ID, time and the tests', () => {
    expect(
      mutantTooltip(mutant, {
        fileName: 'Calc.php',
        line: 4,
        applied: false,
        changed: false,
        tests: { killing: [{ fqcn: 'App\\CalcTest', method: 'adds' }], covering: [{ fqcn: 'App\\CalcTest', method: 'adds' }, { fqcn: 'App\\CalcTest', method: 'subs' }] },
      }),
    ).toBe(
      [
        'Infection\\Mutator\\Arithmetic\\Plus',
        'Killed',
        'Before the rerun: Escaped',
        'Calc.php:5',
        'Mutation ID: c0ffee',
        'Took 120 ms',
        '',
        'Killed by 1 test:',
        '  App\\CalcTest::adds',
        '',
        'Covered by 2 tests:',
        '  App\\CalcTest::adds',
        '  App\\CalcTest::subs',
      ].join('\n'),
    );
  });

  it('says a running mutant is running, and whether its mutation is applied or its file changed', () => {
    const running = { nodeId: '1', file: mutant.file, mutatorClass: mutant.mutatorClass, mutator: 'Plus', hash: 'c0ffee', finished: false };
    expect(mutantTooltip(running, { fileName: 'Calc.php', applied: true, changed: true })).toBe(
      'Infection\\Mutator\\Arithmetic\\Plus\nRunning\nCalc.php\nMutation ID: c0ffee\nApplied to the file: Revert Mutation puts the original code back',
    );
    expect(mutantTooltip(running, { fileName: 'Calc.php', applied: false, changed: true }).split('\n').at(-1)).toBe(
      'Changed since this mutation run: its mutants may no longer match the code, and a rerun may not find them. Run mutation testing again to refresh them',
    );
  });

  it('says a mutant an ended run left without a status is unfinished (#673)', () => {
    const left = { nodeId: '1', file: mutant.file, mutatorClass: mutant.mutatorClass, mutator: 'Plus', hash: 'c0ffee', finished: false };
    expect(mutantTooltip(left, { fileName: 'Calc.php', applied: false, changed: false, unfinished: true })).toBe(
      'Infection\\Mutator\\Arithmetic\\Plus\nUnfinished: the run ended before its result\nCalc.php\nMutation ID: c0ffee',
    );
  });
});
