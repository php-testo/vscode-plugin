import { describe, expect, it } from 'vitest';
import type { MutatedFile, Mutant } from '../../../src/testo/infection/model';
import { rerunNotice, rerunUnits, sourceOf, type RerunUnit } from '../../../src/testo/infection/rerun';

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
