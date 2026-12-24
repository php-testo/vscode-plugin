import * as path from 'node:path';
import { describe, expect, it } from 'vitest';
import type { MutatedFile, Mutant } from '../../../src/testo/infection/model';
import { mutantsUnder, processOfMutationDir, rerunNotice, rerunProgress, rerunUnits, sourceOf, type RerunUnit } from '../../../src/testo/infection/rerun';

type Row = { readonly kind: 'file'; readonly file: MutatedFile } | { readonly kind: 'mutant'; readonly mutant: Mutant };

function file(nodeId: string, filePath: string): MutatedFile {
  return { nodeId, name: filePath.split('/').pop() ?? filePath, path: filePath, mutants: [] };
}

function mutant(of: MutatedFile, hash: string): Mutant {
  const made: Mutant = { nodeId: `${of.nodeId}-${hash}`, file: of.path, mutatorClass: 'Plus', mutator: 'Plus', hash, finished: true };
  of.mutants.push(made);
  return made;
}

function describeUnits(units: readonly RerunUnit[]): string[] {
  return units.map((unit) => (unit.kind === 'one' ? unit.mutant.hash : unit.file.path));
}

describe('rerunUnits (S9 criterion 18)', () => {
  // KT:TestoInfectionTest.kt:307 «a rerun takes a whole file in one process and every other mutant in one of its own».
  const whole = file('f1', '/app/src/A.php');
  const partial = file('f2', '/app/src/B.php');
  const single = file('f3', '/app/src/C.php');
  const a = [mutant(whole, 'a1'), mutant(whole, 'a2')];
  const b = [mutant(partial, 'b1'), mutant(partial, 'b2'), mutant(partial, 'b3')];
  const c = mutant(single, 'c1');
  const files = [whole, partial, single];
  const targets = [...a, ...b.slice(0, 2), c];

  it('takes a whole file of two or more chosen mutants in one process', () => {
    expect(describeUnits(rerunUnits(files, targets, true))).toEqual(['/app/src/A.php', 'b1', 'b2', 'c1']);
  });

  it('takes every mutant alone when whole files are off (git-lines without a path filter)', () => {
    expect(describeUnits(rerunUnits(files, targets, false))).toEqual(['a1', 'a2', 'b1', 'b2', 'c1']);
  });
});

describe('sourceOf (S9 criterion 18)', () => {
  // KT:TestoInfectionTest.kt:112 «a mutated file is matched to the coverage's own spelling of it».
  const sources = ['src/A.php', 'lib/src/A.php', 'src/B.php'];

  it('takes the longest source the path ends with, on either separator', () => {
    expect(sourceOf('/app/lib/src/A.php', sources)).toBe('lib/src/A.php');
    expect(sourceOf('D:\\p\\src\\A.php', sources)).toBe('src/A.php');
    expect(sourceOf('/app/src/C.php', sources)).toBeUndefined();
  });
});

describe('rerunNotice (S9 criterion 18; B:193-195, B:184, B:302; KI:TestoMutationService.kt:432-456)', () => {
  const killed: Mutant = { nodeId: 'k', file: '/a.php', mutatorClass: 'Plus', mutator: 'Plus', hash: 'k', finished: true, status: 'timedOut' };
  const escaped: Mutant = { ...killed, nodeId: 'e', hash: 'e', status: 'escaped' };

  it('scores the rerun mutants', () => {
    expect(rerunNotice({ rerun: [killed, escaped], missing: 0, stopped: false })).toEqual({
      severity: 'info',
      text: 'Rerun: 1 killed, 1 escaped of 2',
    });
  });

  it('warns about mutants no process reported', () => {
    expect(rerunNotice({ rerun: [escaped], missing: 2, stopped: false })).toEqual({
      severity: 'warning',
      text:
        'Rerun: 0 killed, 1 escaped of 1\n' +
        '2 not found: their code has changed since the run, which gives them other IDs. Run mutation testing again',
    });
  });

  // #508 review of S9.4, blocking 1: B:300 as a warning, not «Stopped», while the process may still run.
  it('warns that the stop is not confirmed, with Use Stop to try again', () => {
    expect(rerunNotice({ rerun: [], missing: 2, stopped: true, unconfirmed: 'Infection did not exit within 5 s after it was told to stop' })).toEqual({
      severity: 'warning',
      text: 'Could not confirm that Infection has stopped: Infection did not exit within 5 s after it was told to stop. Its temporary files are kept. Use Stop to try again.',
    });
  });

  // #508 review of S9.4, point 12: the run it belongs to, as `notify(run, …)` titles it (`KI:TestoMutationService.kt:480`).
  it('names the mutation run first when given its title', () => {
    expect(rerunNotice({ rerun: [killed], missing: 0, stopped: false, title: 'All tests' })).toEqual({
      severity: 'info',
      text: 'Mutation testing: All tests. Rerun: 1 killed, 0 escaped of 1',
    });
  });

  it('says Stopped instead after a stop', () => {
    expect(rerunNotice({ rerun: [], missing: 2, stopped: true })).toEqual({ severity: 'info', text: 'Stopped' });
  });

  it('reports a failure with its reason, and a process an earlier stop left', () => {
    expect(rerunNotice({ rerun: [], missing: 1, stopped: false, failure: 'Infection exited with code 1 before mutating anything.', lingering: 'taskkill timed out' })).toEqual({
      severity: 'error',
      text:
        'Rerunning mutants failed: Infection exited with code 1 before mutating anything. They keep their earlier statuses.\n' +
        'An earlier Infection process of this run may still be running (taskkill timed out): check the processes in that interpreter.',
    });
  });
});

describe('processOfMutationDir (S9 criteria 18, 19)', () => {
  it('finds the Testo run folder and process of <run>/p<N>/infection/<ms>', () => {
    expect(processOfMutationDir(path.join('/runs', 'r1', 'p2', 'infection', '1700'))).toEqual({ runFolder: path.join('/runs', 'r1'), processIndex: 2 });
  });

  it('takes no other folder', () => {
    expect(processOfMutationDir(path.join('/runs', 'r1', 'p2', 'other', '1700'))).toBeUndefined();
    expect(processOfMutationDir(path.join('/runs', 'r1', 'px', 'infection', '1700'))).toBeUndefined();
  });
});

describe('mutantsUnder (S9 criterion 18)', () => {
  const one = file('g1', '/app/src/G.php');
  const [m1, m2] = [mutant(one, 'm1'), mutant(one, 'm2')];
  const fileRow: Row = { kind: 'file', file: one };
  const children = (row: Row): Row[] => (row.kind === 'file' ? row.file.mutants.map((each) => ({ kind: 'mutant', mutant: each })) : []);

  it('takes the mutants of the chosen rows and of the rows under them, each once, in order', () => {
    expect(mutantsUnder([{ kind: 'mutant', mutant: m2 }, fileRow], children)).toEqual([m2, m1]);
  });
});

// #564 (point 11 of the S9.4 review): the progress of a rerun, `B:192` and `B:191`.
describe('rerunProgress (S9 criterion 18)', () => {
  const target = (nodeId: string, finished: boolean): Mutant => ({ nodeId, file: '/app/a.php', mutatorClass: 'Plus', mutator: 'Plus', hash: nodeId, finished });

  it('titles the rerun by its count and run, and counts the targets finished so far', () => {
    const targets = [target('a', false), target('b', false), target('c', false)];
    const progress = rerunProgress(targets, 'All tests');
    expect(progress.title).toBe('Rerunning 3 mutants: All tests');
    expect(progress.message()).toBe('0 of 3 mutants');
    (targets[1] as Mutant).finished = true;
    expect(progress.message()).toBe('1 of 3 mutants');
  });
});
