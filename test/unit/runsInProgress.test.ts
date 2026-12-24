import { describe, expect, it } from 'vitest';
import { RunsInProgress } from '../../src/testo/runsInProgress';

describe('runs in progress (S7 criterion 14)', () => {
  it('is busy from a run start to its end, a run without a folder included', () => {
    const runs = new RunsInProgress();
    expect(runs.any).toBe(false);

    runs.observer.runStarted([]);
    expect(runs.any).toBe(true);

    runs.observer.runEnded(false);
    expect(runs.any).toBe(false);
  });

  it('stays busy until the last of two overlapping runs ends', () => {
    const runs = new RunsInProgress();
    runs.observer.runStarted(['/a']);
    runs.observer.runStarted(['/b']);

    runs.observer.runEnded(false);
    expect(runs.any).toBe(true);

    runs.observer.runEnded(true);
    expect(runs.any).toBe(false);
  });

  it('ignores an end it heard no start of', () => {
    const runs = new RunsInProgress();
    runs.observer.runEnded(false);
    runs.observer.runStarted([]);

    expect(runs.any).toBe(true);
  });
});
