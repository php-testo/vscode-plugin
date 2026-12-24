import { describe, expect, it } from 'vitest';
import { coalesce } from '../../src/coalesce';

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
