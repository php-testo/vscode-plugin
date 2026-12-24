import { describe, expect, it } from 'vitest';
import { historyKeep, runsToDelete, type ArchivedRun } from '../../src/testo/retention';

const HOUR = 3_600_000;
const NOW = 1_700_000_000_000;

/** Run [n] started [n] minutes before NOW: a larger n is older. */
function run(n: number, fields: Partial<ArchivedRun> = {}): ArchivedRun {
  return { id: `r${String(n).padStart(3, '0')}`, startedAt: NOW - n * 60_000, profile: 'run', complete: true, retention: 'auto', reportFolders: [], ...fields };
}

function deleted(runs: readonly ArchivedRun[], keep = 10, inProgress: readonly string[] = []): string[] {
  return runsToDelete(runs, { keep, now: NOW, inProgress: new Set(inProgress) }).sort();
}

describe('runsToDelete (S7 criteria 7, 10)', () => {
  it('keeps the newest `keep` complete auto runs and deletes the older ones', () => {
    const runs = Array.from({ length: 7 }, (_, index) => run(index + 1));

    expect(deleted(runs, 5)).toEqual(['r006', 'r007']);
    expect(deleted(runs, 10)).toEqual([]);
  });

  it('deletes a complete discard run at once, and never a locked one', () => {
    expect(deleted([run(1, { retention: 'discard' }), run(2, { retention: 'locked' }), run(3), run(4)], 1)).toEqual(['r001', 'r004']);
  });

  it('lets a locked run take none of the newest places', () => {
    expect(deleted([run(1, { retention: 'locked' }), run(2), run(3)], 1)).toEqual(['r003']);
  });

  it('never deletes a run in progress, nor counts it among the newest', () => {
    expect(deleted([run(1, { complete: false }), run(2), run(3)], 1, ['r001'])).toEqual(['r003']);
  });

  it('deletes an incomplete run not in progress once it is older than 24 hours', () => {
    const young = run(23 * 60, { complete: false });
    const old = run(25 * 60, { complete: false });

    expect(deleted([young, old])).toEqual([old.id]);
    expect(NOW - old.startedAt).toBeGreaterThan(24 * HOUR);
  });

  it("keeps each folder's newest coverage run that lists a report, outside the newest places, even as discard", () => {
    const coverage = run(3, { profile: 'coverage', reportFolders: ['/w'], retention: 'discard' });

    expect(deleted([run(1), run(2), coverage], 1)).toEqual(['r002']);
  });

  it('deletes the kept coverage run once a newer one of the same folder exists', () => {
    const newer = run(2, { profile: 'coverage', reportFolders: ['/w'] });
    const older = run(3, { profile: 'coverage', reportFolders: ['/w'] });

    expect(deleted([run(1), newer, older], 1)).toEqual(['r003']);
  });

  it('treats a mutation run like a coverage run', () => {
    expect(deleted([run(1), run(2, { profile: 'mutation', reportFolders: ['/w'] })], 1)).toEqual([]);
  });
});

describe('historyKeep (S7 criterion 27)', () => {
  it('takes a whole number from 1 up', () => {
    expect(historyKeep(1)).toBe(1);
    expect(historyKeep(50)).toBe(50);
  });

  it('uses 10 for anything else', () => {
    for (const value of [0, -3, 2.5, '5', null, undefined, Number.NaN]) {
      expect(historyKeep(value)).toBe(10);
    }
  });
});
