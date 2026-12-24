import { describe, expect, it } from 'vitest';
import type { MutationRunInfo } from '../../../src/testo/infection/archive';
import { MutationRun, type MutantStatus } from '../../../src/testo/infection/model';
import { endNotice } from '../../../src/testo/infection/runEnd';
import { canRerun, endedRun, hiddenMutators, shownFromArchive, statusIcon, viewMessage, type ShownMutationRun } from '../../../src/testo/infection/shownRun';

// Spec S9 criteria 9, 12, 14 with `TestoBundle.properties:197,199,300`; review findings 3, 11 and 13 of 13652e0.

function run(statuses: readonly MutantStatus[]): MutationRun {
  const result = new MutationRun();
  result.files.push({
    nodeId: 'f',
    name: 'A.php',
    path: '/app/A.php',
    mutants: statuses.map((status, index) => ({ nodeId: String(index), file: '/app/A.php', mutatorClass: 'Plus', mutator: index === 0 ? 'Plus' : 'Minus', hash: String(index), status, finished: true })),
  });
  return result;
}

function info(overrides: Partial<MutationRunInfo> = {}): MutationRunInfo {
  return { title: 'All tests', startedAt: 1_000, finishedAt: 4_000, exitCode: 0, stopped: false, rerunStopped: false, unconfirmedAt: 0, localPaths: new Map(), fingerprints: new Map(), ...overrides };
}

const stop = (): Promise<undefined> => Promise.resolve(undefined);

describe('the shown mutation run', () => {
  it('keeps Stop and puts B:300 first after a stop that could not be confirmed', () => {
    const result = { run: run(['killed']), info: info({ stopped: true, unconfirmedReason: 'taskkill exited with 1' }), outcome: { kind: 'unconfirmed', reason: 'taskkill exited with 1' }, fate: 'keep' } as const;
    const ended = endedRun('/runs/1', result, endNotice(result, 'All tests'), stop, () => 9_000);
    expect(ended.stop).toBe(stop);
    expect(viewMessage(ended, 9_000)).toBe('Could not confirm that Infection has stopped: taskkill exited with 1. Its temporary files are kept. Use Stop to try again.');
  });

  it('drops Stop once the run ended, and gives its score with the time it took', () => {
    const result = { run: run(['killed', 'escaped']), info: info(), outcome: { kind: 'exited', exitCode: 0 }, fate: 'keep' } as const;
    const ended = endedRun('/runs/1', result, endNotice(result, 'All tests'), stop, () => 9_000);
    expect(ended.stop).toBeUndefined();
    expect(ended.finishedAt).toBe(4_000);
    expect(viewMessage(ended, 9_000)).toBe('MSI 50%  ·  covered 50%  ·  1 escaped  ·  2 of 2  ·  3s');
  });

  it('gives a failed run the failure summary', () => {
    const result = { run: run([]), info: info({ exitCode: 1 }), outcome: { kind: 'exited', exitCode: 1 }, fate: 'discard' } as const;
    const ended = endedRun('/runs/1', result, endNotice(result, 'All tests'), stop, () => 9_000);
    expect(viewMessage(ended, 9_000)).toBe('Mutation testing failed: Infection exited with code 1 before mutating anything. The run is not kept in the history.');
  });

  it('counts the time of a live run up to now, and leaves it out of an archived run that has no end', () => {
    const live: ShownMutationRun = { dir: '/runs/1', run: run(['killed']), startedAt: 1_000, localPaths: new Map(), fingerprints: new Map(), stop };
    expect(viewMessage(live, 6_000)).toContain('  ·  5s');
    const archived = shownFromArchive({ dir: '/runs/1', run: run(['killed']), info: info({ finishedAt: 0 }) });
    expect(viewMessage(archived, 6_000)).toBe(viewMessage(archived, 60_000));
    expect(viewMessage(archived, 6_000)).toBe('MSI 100%  ·  covered 100%  ·  0 escaped  ·  1 of 1');
  });

  it('gives each status the icon of the panel (TestoMutationModel.kt:15-24)', () => {
    expect([statusIcon('killed'), statusIcon('escaped'), statusIcon('timedOut'), statusIcon('notCovered'), statusIcon('unfinished')]).toEqual([
      'passed',
      'failed',
      'risky',
      'cancelled',
      'aborted',
    ]);
  });

  it('hides the mutators left unchecked in Filter by Mutator', () => {
    expect([...hiddenMutators(['Minus', 'Plus', 'Throw'], ['Plus'])]).toEqual(['Minus', 'Throw']);
  });
});

// Review of 7026284, point 1: «Rerun These Mutants» is offered only when a click can rerun them, as IDEA disables it
// while the run holds a process (`KI:TestoMutationEditorMarks.kt:242`) and `MutationReruns.rerun` refuses then.
describe('canRerun (spec S9, criteria 18, 24)', () => {
  const live: ShownMutationRun = { dir: '/r/p0/infection/1', run: new MutationRun(), startedAt: 1, localPaths: new Map(), fingerprints: new Map() };
  const base: ShownMutationRun = { ...live, finishedAt: 2 };
  const stop = (): Promise<unknown> => Promise.resolve();

  it('reruns an ended run with nothing of it going on', () => {
    expect(canRerun(base, false)).toBe(true);
  });

  it('does not while Infection runs, while its stop is unconfirmed, or while a rerun of it goes on', () => {
    expect(canRerun({ ...live, stop }, false)).toBe(false);
    expect(canRerun({ ...base, unconfirmed: 'B:300', stop }, false)).toBe(false);
    expect(canRerun(base, true)).toBe(false);
  });
});
