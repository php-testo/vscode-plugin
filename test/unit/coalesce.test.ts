import { afterEach, describe, expect, it, vi } from 'vitest';
import { coalesce, debounce } from '../../src/coalesce';

function manualScheduler(): { schedule: (task: () => void) => void; runAll: () => void; pending: () => number } {
  let tasks: (() => void)[] = [];
  return {
    schedule: (task) => {
      tasks.push(task);
    },
    runAll: () => {
      const due = tasks;
      tasks = [];
      for (const task of due) {
        task();
      }
    },
    pending: () => tasks.length,
  };
}

describe('coalesce', () => {
  it('runs the work once for every request made before it runs', () => {
    const scheduler = manualScheduler();
    let runs = 0;
    const request = coalesce(() => {
      runs++;
    }, scheduler.schedule);
    request();
    request();
    request();
    expect(runs).toBe(0);
    expect(scheduler.pending()).toBe(1);
    scheduler.runAll();
    expect(runs).toBe(1);
  });

  it('runs again for a request made after the work ran', () => {
    const scheduler = manualScheduler();
    let runs = 0;
    const request = coalesce(() => {
      runs++;
    }, scheduler.schedule);
    request();
    scheduler.runAll();
    request();
    scheduler.runAll();
    expect(runs).toBe(2);
  });

  it('runs again for a request the work itself makes', () => {
    const scheduler = manualScheduler();
    let runs = 0;
    const request: () => void = coalesce(() => {
      runs++;
      if (runs === 1) {
        request();
      }
    }, scheduler.schedule);
    request();
    scheduler.runAll();
    scheduler.runAll();
    expect(runs).toBe(2);
  });
});

// #646 b: a settled read waits for the changes to stop, not for a delay after the first one.
describe('debounce', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('runs once, [ms] after the last of the requests in a row', () => {
    vi.useFakeTimers();
    let runs = 0;
    const request = debounce(() => {
      runs++;
    }, 150);
    request();
    vi.advanceTimersByTime(100);
    request();
    vi.advanceTimersByTime(100);
    expect(runs).toBe(0);
    vi.advanceTimersByTime(50);
    expect(runs).toBe(1);
  });

  it('runs again for a request after the run', () => {
    vi.useFakeTimers();
    let runs = 0;
    const request = debounce(() => {
      runs++;
    }, 150);
    request();
    vi.advanceTimersByTime(150);
    request();
    vi.advanceTimersByTime(150);
    expect(runs).toBe(2);
  });
});
