import { describe, expect, it } from 'vitest';
import { MutationRun, type Mutant, type MutantStatus } from '../../../src/testo/infection/model';
import { mutantParent, mutationChildren, mutationRoots, rowId, type MutationViewOptions, type MutationViewRow } from '../../../src/testo/infection/view';

// Spec S9 criteria 13 and 14, with the rows of testo-plugin `TestoMutationPanel.kt:470-598` and the texts of
// `TestoBundle.properties:214-243`.

function mutant(file: string, mutator: string, start: number | undefined, status?: MutantStatus, previousStatus?: MutantStatus): Mutant {
  return {
    nodeId: `${file}:${mutator}:${String(start)}`,
    file,
    mutatorClass: `Infection\\Mutator\\${mutator}`,
    mutator,
    hash: `${mutator}${String(start)}`,
    ...(start === undefined ? {} : { start, end: start + 1 }),
    ...(status === undefined ? {} : { status }),
    ...(previousStatus === undefined ? {} : { previousStatus }),
    finished: status !== undefined,
  };
}

/** `/app/src/Calc.php` with three mutants and `/app/src/A.php` with one, as a finished run. */
function sampleRun(): MutationRun {
  const run = new MutationRun();
  run.files.push(
    {
      nodeId: 'calc',
      name: 'Calc.php',
      path: '/app/src/Calc.php',
      mutants: [
        mutant('/app/src/Calc.php', 'Plus', 40, 'escaped'),
        mutant('/app/src/Calc.php', 'FalseValue', 10, 'killed'),
        mutant('/app/src/Calc.php', 'Plus', 70, 'killed', 'escaped'),
      ],
    },
    { nodeId: 'a', name: 'A.php', path: '/app/src/A.php', mutants: [mutant('/app/src/A.php', 'FalseValue', 5, 'notCovered')] },
  );
  return run;
}

const OPTIONS: MutationViewOptions = {
  grouping: 'file',
  escapedOnly: false,
  hiddenMutators: new Set(),
  changed: new Set(),
  applied: new Set(),
  rerunning: new Set(),
  running: false,
  lineOf: (each) => (each.start === undefined ? undefined : each.start / 10),
};

function text(rows: readonly MutationViewRow[]): string[] {
  return rows.map((row) => [row.label, ...row.description].join(' | '));
}

describe('the Mutations view rows (spec S9, criterion 13)', () => {
  it('groups by file, sorted by name, each with its escaped count, «done of total» and the file MSI', () => {
    const run = sampleRun();
    const roots = mutationRoots(run, OPTIONS);
    expect(text(roots)).toEqual(['A.php | 1 of 1 | 0% (0/1)', 'Calc.php | 1 escaped | 3 of 3 | 66% (2/3)']);
    expect(roots.map((row) => row.kind)).toEqual(['file', 'file']);
  });

  it('lists a file’s mutants by offset, titled by mutator, with line, status and its change', () => {
    const run = sampleRun();
    const calc = mutationRoots(run, OPTIONS)[1];
    if (calc === undefined) {
      throw new Error('no Calc.php row');
    }
    expect(text(mutationChildren(run, calc, OPTIONS))).toEqual([
      'FalseValue | line 2 | Killed',
      'Plus | line 5 | Escaped',
      'Plus | line 8 | Escaped → Killed',
    ]);
  });

  it('groups by mutator, sorted by name, titled by file, «changed since the run» outside file grouping', () => {
    const run = sampleRun();
    const options: MutationViewOptions = { ...OPTIONS, grouping: 'mutator', changed: new Set(['/app/src/Calc.php']) };
    const roots = mutationRoots(run, options);
    expect(text(roots)).toEqual(['FalseValue | 2', 'Plus | 1 escaped | 2']);
    const plus = roots[1];
    if (plus === undefined) {
      throw new Error('no Plus row');
    }
    expect(text(mutationChildren(run, plus, options))).toEqual([
      'Calc.php | line 5 | Escaped | changed since the run',
      'Calc.php | line 8 | Escaped → Killed | changed since the run',
    ]);
  });

  it('groups by status in Infection’s order, a running group first, without the escaped count, titled «mutator · file»', () => {
    const run = sampleRun();
    run.files[1]?.mutants.push(mutant('/app/src/A.php', 'Minus', 8));
    const options: MutationViewOptions = { ...OPTIONS, grouping: 'status', running: true };
    const roots = mutationRoots(run, options);
    expect(text(roots)).toEqual(['Running | 1', 'Killed | 2', 'Escaped | 1', 'Not covered | 1']);
    const killed = roots[1];
    if (killed === undefined) {
      throw new Error('no Killed row');
    }
    expect(text(mutationChildren(run, killed, options))).toEqual([
      'FalseValue · Calc.php | line 2 | Killed',
      'Plus · Calc.php | line 8 | Escaped → Killed',
    ]);
    expect(mutationChildren(run, roots[0] ?? killed, options)[0]?.icon).toBe('running');
  });

  // #673: Infection crashed mid-run and left mutants without a result; the group said «Running» with a spinner.
  it('groups the mutants an ended run left without a status as Unfinished, the group and its rows with the same icon', () => {
    const run = sampleRun();
    run.files[1]?.mutants.push(mutant('/app/src/A.php', 'Minus', 80), mutant('/app/src/A.php', 'Throw_', 90));
    const options: MutationViewOptions = { ...OPTIONS, grouping: 'status' };
    const roots = mutationRoots(run, options);
    expect(text(roots)).toEqual(['Unfinished | 2', 'Killed | 2', 'Escaped | 1', 'Not covered | 1']);
    const unfinished = roots[0];
    if (unfinished === undefined) {
      throw new Error('no Unfinished row');
    }
    expect(unfinished.icon).toBe('unfinished');
    expect(mutationChildren(run, unfinished, options).map((row) => row.icon)).toEqual(['unfinished', 'unfinished']);

    const minus = run.mutants.find((each) => each.mutator === 'Minus');
    if (minus === undefined) {
      throw new Error('no Minus mutant');
    }
    const rerunning: MutationViewOptions = { ...options, rerunning: new Set([minus.nodeId]) };
    const rows = mutationRoots(run, rerunning);
    expect(text(rows)).toEqual(['Running | 1', 'Unfinished | 1', 'Killed | 2', 'Escaped | 1', 'Not covered | 1']);
    expect(rows.slice(0, 2).map((row) => row.icon)).toEqual(['running', 'unfinished']);
    expect(text(mutationChildren(run, rows[0] ?? unfinished, rerunning))).toEqual(['Minus · A.php | line 9']);
    expect(mutantParent(run, minus, rerunning)?.label).toBe('Running');
  });

  it('marks a file changed since the run, and an applied mutant as applied', () => {
    const run = sampleRun();
    const applied = run.files[0]?.mutants[0]?.nodeId ?? '';
    const options: MutationViewOptions = { ...OPTIONS, changed: new Set(['/app/src/Calc.php']), applied: new Set([applied]) };
    const calc = mutationRoots(run, options)[1];
    if (calc === undefined) {
      throw new Error('no Calc.php row');
    }
    expect(text([calc])).toEqual(['Calc.php | 1 escaped | 3 of 3 | 66% (2/3) | changed since the run']);
    expect(text(mutationChildren(run, calc, options))[1]).toBe('Plus | line 5 | Escaped | applied');
  });
});

describe('the Mutations view filters (spec S9, criterion 14)', () => {
  it('«Show Only Escaped» keeps escaped, formerly escaped and rerunning mutants', () => {
    const run = sampleRun();
    const rerun = run.files[1]?.mutants[0]?.nodeId ?? '';
    const options: MutationViewOptions = { ...OPTIONS, grouping: 'status', escapedOnly: true, rerunning: new Set([rerun]) };
    expect(text(mutationRoots(run, options))).toEqual(['Killed | 1', 'Escaped | 1', 'Not covered | 1']);
  });

  it('«Filter by Mutator» hides the mutators left out, and files with nothing left', () => {
    const run = sampleRun();
    const options: MutationViewOptions = { ...OPTIONS, hiddenMutators: new Set(['FalseValue']) };
    expect(text(mutationRoots(run, options))).toEqual(['Calc.php | 1 escaped | 3 of 3 | 66% (2/3)']);
  });
});

describe('revealing a mutant row (spec S9, criterion 24)', () => {
  it('finds the row above a mutant under each grouping, and none for a filtered one', () => {
    const run = sampleRun();
    const target = run.files[0]?.mutants[0] as Mutant;
    expect(mutantParent(run, target, OPTIONS)?.label).toBe('Calc.php');
    expect(mutantParent(run, target, { ...OPTIONS, grouping: 'mutator' })?.label).toBe('Plus');
    expect(mutantParent(run, target, { ...OPTIONS, grouping: 'status' })?.label).toBe('Escaped');
    expect(mutantParent(run, target, { ...OPTIONS, hiddenMutators: new Set(['Plus']) })).toBeUndefined();
  });

  it('gives each row an id unique in the tree', () => {
    const run = sampleRun();
    for (const grouping of ['file', 'mutator', 'status'] as const) {
      const options = { ...OPTIONS, grouping };
      const rows = mutationRoots(run, options).flatMap((root) => [root, ...mutationChildren(run, root, options)]);
      expect(new Set(rows.map(rowId)).size).toBe(rows.length);
    }
  });
});
