import { describe, expect, it } from 'vitest';
import { historyRow, isMutableRun, panelRunContext, runColour, runContextValue, runSummary, HISTORY_EMPTY } from '../../src/testo/historyRows';
import type { RunManifest } from '../../src/testo/runManifest';

/** A complete run of the Run profile; cases follow `KT:TestoRunHistoryPresentationTest.kt:13-58`. */
function manifest(fields: Partial<RunManifest> = {}): RunManifest {
  return {
    format: 1,
    profile: 'run',
    folders: ['d:/proj'],
    label: 'All tests',
    startedAt: 1_700_000_000_000,
    request: 'all',
    versions: { extension: '0.1.0' },
    retention: 'auto',
    processes: [],
    counts: {},
    reports: [],
    cancelled: false,
    endedAt: 1_700_000_005_000,
    ...fields,
  };
}

const at = (ms: number): string => `T${String(ms)}`;

describe('runSummary (S7 criterion 11)', () => {
  it('counts failed, error and aborted as failures, and not risky or skipped', () => {
    expect(runSummary({ passed: 100, failed: 40, error: 1, aborted: 1, risky: 2, skipped: 1 })).toBe('145 total, 42 failed');
  });

  it('says so for a clean run', () => {
    expect(runSummary({ passed: 10, skipped: 2 })).toBe('12 total, all passed');
  });

  it('has no tally for a run that reported no tests', () => {
    expect(runSummary({})).toBe('no tests');
    expect(runSummary(undefined)).toBe('no tests');
  });
});

describe('runColour (S7 criterion 11)', () => {
  it('is grey for a cancelled run whatever its tests said', () => {
    expect(runColour(manifest({ cancelled: true, verdict: 'failure', counts: { failed: 2 } }))).toBe('cancelled');
    expect(runColour(manifest({ verdict: 'failureCancelled' }))).toBe('cancelled');
    expect(runColour(manifest({ verdict: 'successCancelled' }))).toBe('cancelled');
  });

  it('follows the verdict', () => {
    expect(runColour(manifest({ verdict: 'failure', counts: { passed: 3 } }))).toBe('failed');
    expect(runColour(manifest({ verdict: 'success', counts: { passed: 3 } }))).toBe('passed');
  });

  it('judges a run without a verdict by its tests', () => {
    expect(runColour(manifest({ counts: { passed: 3, error: 1 } }))).toBe('failed');
    expect(runColour(manifest({ counts: { passed: 3, risky: 1 } }))).toBe('passed');
  });
});

describe('historyRow (S7 criterion 11)', () => {
  it('gives the label, the time and the summary, and the profile icon', () => {
    const row = historyRow(manifest({ label: 'MathTest and 2 more', counts: { passed: 2, failed: 1 }, verdict: 'failure' }), { shown: false, formatTime: at });

    expect(row).toEqual({ label: 'MathTest and 2 more', description: 'T1700000000000 · 3 total, 1 failed', icon: 'run', colour: 'failed' });
  });

  it('marks a locked run and the run the panel shows', () => {
    const row = historyRow(manifest({ profile: 'coverage', retention: 'locked', verdict: 'success', counts: { passed: 1 } }), { shown: true, formatTime: at });

    expect(row.description).toBe('T1700000000000 · 1 total, all passed · locked · shown');
    expect(row.icon).toBe('coverage');
  });
});

describe('the empty history (S7 criterion 12)', () => {
  it('quotes IDEA', () => {
    expect(HISTORY_EMPTY).toBe('No archived Testo runs yet — run some tests first');
  });
});

describe('panelRunContext (S7 criterion 19)', () => {
  it('checks the retention of the run the panel shows, live or replayed', () => {
    expect(panelRunContext({ replay: false }, 'locked')).toEqual({ run: true, replay: false, retention: 'locked' });
    expect(panelRunContext({ replay: true }, 'discard')).toEqual({ run: true, replay: true, retention: 'discard' });
  });

  it('offers no run actions with no run shown, or when its run.json is gone', () => {
    expect(panelRunContext(undefined, undefined)).toEqual({ run: false, replay: false, retention: 'auto' });
    expect(panelRunContext({ replay: true }, undefined)).toEqual({ run: false, replay: false, retention: 'auto' });
  });
});

describe('runContextValue (S9 criterion 2: the run actions on a complete run, the report once one exists)', () => {
  it('names the retention, then whether the run is complete, then whether it has a mutation report', () => {
    expect(runContextValue({ retention: 'locked', profile: 'run' }, false)).toBe('testoRun-locked');
    expect(runContextValue(manifest({ retention: 'auto', endedAt: 5 }), false)).toBe('testoRun-auto-complete');
    expect(runContextValue(manifest({ retention: 'discard', endedAt: 5 }), true)).toBe('testoRun-discard-complete-report');
  });

  it('marks a complete Coverage or Mutation run as one Mutate is offered for (S13 criterion 19)', () => {
    expect(runContextValue(manifest({ profile: 'coverage', endedAt: 5 }), false)).toBe('testoRun-auto-complete-mutable');
    expect(runContextValue(manifest({ profile: 'mutation', retention: 'locked', endedAt: 5 }), true)).toBe('testoRun-locked-complete-mutable-report');
    expect(runContextValue(manifest({ profile: 'debug', endedAt: 5 }), false)).toBe('testoRun-auto-complete');
    expect(runContextValue({ retention: 'auto', profile: 'coverage' }, false)).toBe('testoRun-auto');
  });
});

describe('isMutableRun (S13 criterion 19)', () => {
  it('is true for a complete Coverage or Mutation run only', () => {
    expect(isMutableRun(manifest({ profile: 'coverage', endedAt: 5 }))).toBe(true);
    expect(isMutableRun(manifest({ profile: 'mutation', endedAt: 5 }))).toBe(true);
    expect(isMutableRun(manifest({ profile: 'run', endedAt: 5 }))).toBe(false);
    expect(isMutableRun(manifest({ profile: 'debug', endedAt: 5 }))).toBe(false);
    expect(isMutableRun({ profile: 'coverage' })).toBe(false);
    expect(isMutableRun(undefined)).toBe(false);
  });
});
