import { describe, expect, it } from 'vitest';
import { ActiveReruns } from '../../../src/testo/infection/activeReruns';

// #508 review of S9.4, blocking 1 and points 5, 11 (criteria 9, 18): the reruns of the Mutations view, one per kept run.
// IDEA keeps the stopper while a tool is pending, and `holdsProcess` disables Rerun and keeps Stop
// (`KI:TestoMutationService.kt:330`, `KI:TestoMutationModel.kt:230-236`).

class FakeRerun {
  holdsProcess = false;
  stops = 0;

  stop(): Promise<void> {
    this.stops++;
    return Promise.resolve();
  }
}

const A = '/runs/1/p0/infection/100';
const B = '/runs/2/p0/infection/200';

describe('ActiveReruns', () => {
  it('starts one rerun per kept run, and marks its mutants', () => {
    const reruns = new ActiveReruns<FakeRerun>();
    expect(reruns.start(A, new FakeRerun(), new Set(['m1', 'm2']))).toBe(true);
    expect(reruns.start(A, new FakeRerun(), new Set(['m3']))).toBe(false);
    expect(reruns.start(B, new FakeRerun(), new Set(['m3']))).toBe(true);
    expect(reruns.state(A)).toEqual({ rerunning: true, marks: new Set(['m1', 'm2']) });
  });

  it('gives the state of the kept run asked for, not of another one', () => {
    const reruns = new ActiveReruns<FakeRerun>();
    reruns.start(A, new FakeRerun(), new Set(['m1']));
    expect(reruns.state(B)).toEqual({ rerunning: false, marks: new Set() });
    expect(reruns.state(undefined)).toEqual({ rerunning: false, marks: new Set() });
  });

  it('routes Stop to the rerun of that kept run only', () => {
    const reruns = new ActiveReruns<FakeRerun>();
    const a = new FakeRerun();
    reruns.start(A, a, new Set());
    expect(reruns.stop(B)).toBe(false);
    expect(reruns.stop(A)).toBe(true);
    expect(a.stops).toBe(1);
  });

  it('forgets a rerun that ended with its process gone', () => {
    const reruns = new ActiveReruns<FakeRerun>();
    const a = new FakeRerun();
    reruns.start(A, a, new Set(['m1']));
    reruns.end(A, a);
    expect(reruns.state(A)).toEqual({ rerunning: false, marks: new Set() });
    expect(reruns.start(A, new FakeRerun(), new Set())).toBe(true);
  });

  it('keeps a rerun whose stop went unconfirmed: Stop tries again, no new rerun starts, until its process is released', () => {
    const reruns = new ActiveReruns<FakeRerun>();
    const a = new FakeRerun();
    reruns.start(A, a, new Set(['m1']));
    a.holdsProcess = true;
    reruns.end(A, a);
    expect(reruns.state(A)).toEqual({ rerunning: true, marks: new Set() });
    expect(reruns.start(A, new FakeRerun(), new Set())).toBe(false);
    expect(reruns.stop(A)).toBe(true);
    expect(a.stops).toBe(1);

    reruns.released(A, a);
    expect(reruns.state(A).rerunning).toBe(false);
    expect(reruns.start(A, new FakeRerun(), new Set())).toBe(true);
  });

  it('leaves a newer rerun of the same kept run alone when an older one is released', () => {
    const reruns = new ActiveReruns<FakeRerun>();
    const old = new FakeRerun();
    reruns.start(A, old, new Set());
    reruns.end(A, old);
    const newer = new FakeRerun();
    reruns.start(A, newer, new Set(['m2']));
    reruns.released(A, old);
    reruns.end(A, old);
    expect(reruns.state(A)).toEqual({ rerunning: true, marks: new Set(['m2']) });
  });
});
