import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LazyRefresh, SETTLE_MS } from '../../src/lazyRefresh';

interface Probe {
  readonly refresh: LazyRefresh<number>;
  readonly applied: number[];
  computed: number;
  inSight: boolean;
  /** Ends the computations started so far, in the order given, with their own number. */
  readonly finish: (...order: number[]) => Promise<void>;
}

function probe(inSight: boolean): Probe {
  const pending: (() => void)[] = [];
  const state: Probe = {
    applied: [],
    computed: 0,
    inSight,
    finish: async (...order) => {
      for (const index of order) {
        pending[index]?.();
      }
      await vi.runAllTimersAsync();
    },
    refresh: new LazyRefresh<number>({
      inSight: () => state.inSight,
      compute: () => {
        const number = state.computed++;
        return new Promise((resolve) => pending.push(() => { resolve(number); }));
      },
      apply: (result) => state.applied.push(result),
      delay: (task, ms) => {
        const timer = setTimeout(task, ms);
        return () => { clearTimeout(timer); };
      },
    }),
  };
  return state;
}

describe('LazyRefresh', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('computes nothing for a change out of sight, then once when it comes into sight', async () => {
    const p = probe(false);
    p.refresh.changed();
    p.refresh.changed();
    await vi.advanceTimersByTimeAsync(SETTLE_MS * 2);
    expect(p.computed).toBe(0);
    p.inSight = true;
    p.refresh.seen();
    p.refresh.seen();
    await p.finish(0);
    expect(p.computed).toBe(1);
    expect(p.applied).toEqual([0]);
  });

  it('computes once for a burst of changes in sight, after they settle', async () => {
    const p = probe(true);
    p.refresh.seen();
    await p.finish(0);
    for (let step = 0; step < 5; step++) {
      p.refresh.changed();
      await vi.advanceTimersByTimeAsync(SETTLE_MS - 1);
    }
    expect(p.computed).toBe(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(p.computed).toBe(2);
    await p.finish(1);
    expect(p.applied).toEqual([0, 1]);
  });

  it('does not compute again on coming into sight when nothing changed', async () => {
    const p = probe(true);
    p.refresh.seen();
    await p.finish(0);
    p.refresh.seen();
    expect(p.computed).toBe(1);
  });

  it('keeps a change whose settle time ends out of sight for the next time it is in sight', async () => {
    const p = probe(true);
    p.refresh.seen();
    await p.finish(0);
    p.refresh.changed();
    p.inSight = false;
    await vi.advanceTimersByTimeAsync(SETTLE_MS);
    expect(p.computed).toBe(1);
    p.inSight = true;
    p.refresh.seen();
    expect(p.computed).toBe(2);
  });

  it('computes at once on now(), in sight or not, and drops a change still settling', async () => {
    const p = probe(false);
    p.refresh.changed();
    const done = p.refresh.now();
    expect(p.computed).toBe(1);
    await p.finish(0);
    await done;
    expect(p.applied).toEqual([0]);
    p.inSight = true;
    p.refresh.changed();
    void p.refresh.now();
    await vi.advanceTimersByTimeAsync(SETTLE_MS);
    expect(p.computed).toBe(2);
  });

  it('applies only the newest computation when an older one ends later', async () => {
    const p = probe(true);
    void p.refresh.now();
    void p.refresh.now();
    await p.finish(1, 0);
    expect(p.applied).toEqual([1]);
  });

  it('rejects now() with the failure, and computes again the next time it is in sight', async () => {
    const pending: (() => void)[] = [];
    let calls = 0;
    const refresh = new LazyRefresh<number>({
      inSight: () => true,
      compute: () => {
        calls++;
        return calls === 1 ? Promise.reject(new Error('php -m failed')) : new Promise((resolve) => pending.push(() => { resolve(calls); }));
      },
      apply: () => undefined,
      delay: (task, ms) => {
        const timer = setTimeout(task, ms);
        return () => { clearTimeout(timer); };
      },
    });
    await expect(refresh.now()).rejects.toThrow('php -m failed');
    refresh.seen();
    expect(calls).toBe(2);
  });
});
