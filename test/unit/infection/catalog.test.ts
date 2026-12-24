import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { DISCARDED_FILE, MutationArchive, type MutationRunInfo } from '../../../src/testo/infection/archive';
import { latestReport, mutationCatalog, runEntries, type CatalogEntry } from '../../../src/testo/infection/catalog';
import { MutationRun } from '../../../src/testo/infection/model';
import { MutationStream } from '../../../src/testo/infection/stream';
import { startManifest, type RunEnding, type RunManifest } from '../../../src/testo/runManifest';

// Spec S9 criterion 15: «Select Mutation Run…» lists the archived mutation runs of every Testo run in the history,
// each with its Testo run's label and verdict. The fixture run: 19 mutants, 1 escaped, MSI 94% as Infection printed it.
const STREAM = readFileSync('test/fixtures/infection/retry.teamcity.txt', 'utf8');

const temporary: string[] = [];

afterEach(() => {
  for (const dir of temporary.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

function tempDir(): string {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'testo-catalog-'));
  temporary.push(dir);
  return dir;
}

function info(startedAt: number, finishedAt: number): MutationRunInfo {
  return {
    title: 'retry',
    startedAt,
    finishedAt,
    exitCode: 0,
    stopped: false,
    rerunStopped: false,
    unconfirmedAt: 0,
    localPaths: new Map(),
    fingerprints: new Map(),
  };
}

function manifest(label: string, overrides: Partial<RunEnding> = {}): RunManifest {
  return { ...startManifest({ profile: 'coverage', folders: [], label, startedAt: 1, request: 'all', versions: { extension: '0.1.0' } }), ...overrides };
}

/** Saves a finished mutation run of the fixture stream under process [index] of [runFolder]. */
function saveRun(archive: MutationArchive, runFolder: string, index: number, startedAt: number): string {
  const dir = path.join(runFolder, `p${String(index)}`, 'infection', String(startedAt));
  mkdirSync(dir, { recursive: true });
  const run = new MutationRun();
  const stream = new MutationStream(run);
  stream.feed(STREAM, 'stdout');
  stream.flush();
  archive.writeSummary(dir, run, info(startedAt, startedAt + 4_250));
  return dir;
}

describe('the mutation runs of the history (spec S9, criterion 15)', () => {
  it('lists every kept mutation run of every process of every Testo run, with what the picker shows', () => {
    const archive = new MutationArchive();
    const storage = tempDir();
    const first = path.join(storage, 'a');
    const second = path.join(storage, 'b');
    const one = saveRun(archive, first, 1, 1_000);
    const two = saveRun(archive, first, 2, 3_000);
    const three = saveRun(archive, second, 1, 2_000);
    const catalog = mutationCatalog(
      [
        { id: 'a', path: first, manifest: manifest('All tests', { verdict: 'success' }) },
        { id: 'b', path: second, manifest: manifest('CalcTest', { verdict: 'failure' }) },
      ],
      archive,
    );
    expect(catalog.map((entry) => [entry.dir, entry.testoRunId, entry.processIndex, entry.startedAt])).toEqual([
      [one, 'a', 1, 1_000],
      [two, 'a', 2, 3_000],
      [three, 'b', 1, 2_000],
    ]);
    expect(catalog[0]?.picker).toEqual({
      testoRun: 'All tests',
      verdict: 'Passed',
      msi: 94,
      finished: 19,
      mutants: 19,
      escaped: 1,
      elapsedMs: 4_250,
    });
    expect(catalog[2]?.picker.verdict).toBe('Failed');
  });

  it('calls a cancelled Testo run cancelled, and leaves out discarded runs and folders without a summary', () => {
    const archive = new MutationArchive();
    const storage = tempDir();
    const folder = path.join(storage, 'a');
    const kept = saveRun(archive, folder, 1, 1_000);
    const discarded = saveRun(archive, folder, 1, 2_000);
    writeFileSync(path.join(discarded, DISCARDED_FILE), '');
    mkdirSync(path.join(folder, 'p1', 'infection', '3000'), { recursive: true });
    const catalog = mutationCatalog([{ id: 'a', path: folder, manifest: manifest('All tests', { cancelled: true }) }], archive);
    expect(catalog.map((entry) => entry.dir)).toEqual([kept]);
    expect(catalog[0]?.picker.verdict).toBe('Cancelled');
  });

  it('gives a run with no score no MSI, and an unfinished run no elapsed time', () => {
    const archive = new MutationArchive();
    const storage = tempDir();
    const folder = path.join(storage, 'a');
    const dir = path.join(folder, 'p1', 'infection', '1000');
    mkdirSync(dir, { recursive: true });
    writeFileSync(path.join(dir, 'mutation.json'), JSON.stringify({ title: 'retry', startedAt: 1_000, finishedAt: 0, mutants: 0, escaped: 0, msi: null }));
    const catalog = mutationCatalog([{ id: 'a', path: folder, manifest: manifest('All tests') }], archive);
    expect(catalog[0]?.picker).toEqual({ testoRun: 'All tests', verdict: 'Passed', finished: 0, mutants: 0, escaped: 0, elapsedMs: 0 });
  });
});

describe('runEntries and latestReport (criterion 2: «Mutation Runs…» and «Open Mutation Report» of one run)', () => {
  const entry = (dir: string, testoRunId: string, startedAt: number): CatalogEntry => ({
    dir,
    testoRunId,
    processIndex: 0,
    startedAt,
    picker: { testoRun: testoRunId, verdict: 'Passed', finished: 0, mutants: 0, escaped: 0, elapsedMs: 0 },
  });
  const entries = [entry('/a/1', 'a', 1), entry('/b/2', 'b', 2), entry('/a/3', 'a', 3), entry('/a/4', 'a', 4)];

  it('keeps the mutation runs of one Testo run', () => {
    expect(runEntries(entries, 'a').map((each) => each.dir)).toEqual(['/a/1', '/a/3', '/a/4']);
  });

  it('gives the report of the newest mutation run of the Testo run that wrote one', () => {
    const written = new Set([path.join('/a/1', 'report.html'), path.join('/a/3', 'report.html')]);
    expect(latestReport(entries, 'a', (file) => written.has(file))).toBe(path.join('/a/3', 'report.html'));
    expect(latestReport(entries, 'b', (file) => written.has(file))).toBeUndefined();
  });
});

// #556 point 2 (finding 8 of S9.2): the run in progress is in the picker, so the view can go back to it.
describe('the mutation run in progress (spec S9, criterion 15)', () => {
  it('lists a live run, which has no summary yet, as running with its progress', () => {
    const archive = new MutationArchive();
    const folder = path.join(tempDir(), 'a');
    const kept = saveRun(archive, folder, 0, 1_000);
    const dir = path.join(folder, 'p0', 'infection', '5000');
    mkdirSync(dir, { recursive: true });
    const run = new MutationRun();
    const stream = new MutationStream(run);
    stream.feed(STREAM, 'stdout');
    stream.flush();
    const catalog = mutationCatalog([{ id: 'a', path: folder, manifest: manifest('All tests', { verdict: 'success' }) }], archive, [{ dir, run, startedAt: 5_000 }], 7_500);
    expect(catalog.map((entry) => [entry.dir, entry.processIndex, entry.startedAt])).toEqual([[kept, 0, 1_000], [dir, 0, 5_000]]);
    expect(catalog[1]?.picker).toEqual({ testoRun: 'All tests', verdict: 'Passed', running: true, finished: 19, mutants: 19, escaped: 1, elapsedMs: 2_500 });
  });

  it('shows a live run once, in place of a summary it already wrote, and leaves out one of a Testo run not listed', () => {
    const archive = new MutationArchive();
    const folder = path.join(tempDir(), 'a');
    const dir = saveRun(archive, folder, 0, 1_000);
    const run = new MutationRun();
    const other = path.join(tempDir(), 'b', 'p0', 'infection', '9');
    const catalog = mutationCatalog([{ id: 'a', path: folder, manifest: manifest('All tests') }], archive, [{ dir, run, startedAt: 1_000 }, { dir: other, run, startedAt: 9 }], 2_000);
    expect(catalog.map((entry) => [entry.dir, entry.picker.running])).toEqual([[dir, true]]);
  });
});
