import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { MutationArchive, type MutationRunInfo } from '../../../src/testo/infection/archive';
import { mutationCatalog } from '../../../src/testo/infection/catalog';
import { MutationRun } from '../../../src/testo/infection/model';
import { mutationOutcome, runRowDescription, runRowIcon } from '../../../src/testo/infection/viewText';
import { startManifest } from '../../../src/testo/runManifest';

// Spec S15 criteria 2 and 3: a row of «Mutation Runs» has the picker text as its label, the start time as its
// description («· shown» added for the run «Mutations» shows), and the run's outcome, a spinner or a pin as its icon.

const temporary: string[] = [];

afterEach(() => {
  for (const dir of temporary.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

const ended = { stopped: false, exitCode: 0 };

describe('the outcome of a kept mutation run (S15 criterion 2)', () => {
  it('is passed when Infection exited with 0', () => {
    expect(mutationOutcome(ended)).toBe('passed');
  });

  it('is cancelled when the user stopped it, whatever its exit code', () => {
    expect(mutationOutcome({ stopped: true, exitCode: null })).toBe('cancelled');
    expect(mutationOutcome({ stopped: true, exitCode: 1 })).toBe('cancelled');
  });

  it('is failed when Infection exited with another code, gave no code, or the run failed to start', () => {
    expect(mutationOutcome({ stopped: false, exitCode: 1 })).toBe('failed');
    expect(mutationOutcome({ stopped: false, exitCode: null })).toBe('failed');
    expect(mutationOutcome({ ...ended, failureReason: 'Infection is not installed' })).toBe('failed');
  });

  it('comes with each kept entry of the catalog; a live entry has none', () => {
    const archive = new MutationArchive();
    const runFolder = mkdtempSync(path.join(os.tmpdir(), 'testo-run-rows-'));
    temporary.push(runFolder);
    const kept = path.join(runFolder, 'p0', 'infection', '1000');
    const stopped = path.join(runFolder, 'p0', 'infection', '2000');
    const live = path.join(runFolder, 'p0', 'infection', '3000');
    for (const dir of [kept, stopped, live]) {
      mkdirSync(dir, { recursive: true });
    }
    const info = (startedAt: number, stop: boolean): MutationRunInfo => ({
      title: 'All tests', startedAt, finishedAt: startedAt + 1_000, exitCode: stop ? null : 0, stopped: stop, rerunStopped: false,
      unconfirmedAt: 0, localPaths: new Map(), fingerprints: new Map(),
    });
    archive.writeSummary(kept, new MutationRun(), info(1_000, false));
    archive.writeSummary(stopped, new MutationRun(), info(2_000, true));
    const manifest = startManifest({ profile: 'coverage', folders: [], label: 'All tests', startedAt: 1, request: 'all', versions: { extension: '0.1.0' } });
    const catalog = mutationCatalog([{ id: 'r', path: runFolder, manifest }], archive, [{ dir: live, run: new MutationRun(), startedAt: 3_000 }], 4_000);
    expect(catalog.map((entry) => [path.basename(entry.dir), entry.outcome])).toEqual([
      ['1000', 'passed'],
      ['2000', 'cancelled'],
      ['3000', undefined],
    ]);
  });
});

describe('the icon of a row (S15 criterion 2)', () => {
  const entry = (dir: string, outcome: 'passed' | 'failed' | 'cancelled' | undefined, running = false) =>
    ({ dir, ...(outcome === undefined ? {} : { outcome }), picker: { ...(running ? { running: true } : {}) } });

  it('is the outcome of a kept run that is not pinned', () => {
    const none = new Set<string>();
    expect(['passed', 'failed', 'cancelled'].map((outcome) => runRowIcon(entry('/a', outcome as 'passed'), none))).toEqual(['passed', 'failed', 'cancelled']);
  });

  it('is a pin for a pinned kept run', () => {
    expect(runRowIcon(entry('/a', 'failed'), new Set(['/a']))).toBe('pinned');
  });

  it('is a spinner while the run goes, pinned or not', () => {
    expect(runRowIcon(entry('/a', undefined, true), new Set())).toBe('running');
    expect(runRowIcon(entry('/a', undefined, true), new Set(['/a']))).toBe('running');
  });
});

describe('the description of a row (S15 criteria 2, 3)', () => {
  it('is the start date and time', () => {
    expect(runRowDescription('26.12.2026, 02:10:00', false)).toBe('26.12.2026, 02:10:00');
  });

  it('ends with «· shown» for the run «Mutations» shows', () => {
    expect(runRowDescription('26.12.2026, 02:10:00', true)).toBe('26.12.2026, 02:10:00 · shown');
  });
});
