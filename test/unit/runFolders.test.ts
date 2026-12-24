import { chmodSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { RunFolders, writtenReportPath } from '../../src/testo/runFolders';

let storage: string;
let clock: number;
let folders: RunFolders;

const START = Date.UTC(2026, 11, 24, 3, 47, 5, 250);

beforeEach(() => {
  storage = mkdtempSync(path.join(tmpdir(), 'testo-runs-'));
  clock = START;
  folders = new RunFolders(storage, () => clock);
});

afterEach(() => {
  rmSync(storage, { recursive: true, force: true });
});

const runIds = (): string[] => readdirSync(path.join(storage, 'runs')).sort();
const readRecord = (id: string): unknown => JSON.parse(readFileSync(path.join(storage, 'runs', id, 'run.json'), 'utf8'));

/** Starts and ends a run, one second after the one before. */
function finishedRun(profile: 'run' | 'debug' | 'coverage' = 'run', reports: { folder: string }[] = []): string {
  clock += 1000;
  const run = folders.start({ profile, folders: ['/w'] });
  folders.end(run.id, reports.map((report) => ({ format: 'html', path: '/x.html', name: 'HTML report', ...report })));
  return run.id;
}

// Each test makes and deletes run folders on disk: under a loaded machine one took 8.5 s, past vitest's 5 s.
describe('RunFolders (S5 criterion 5)', { timeout: 30_000 }, () => {
  it('creates runs/<run id>/ with its run.json, and process folders p<N> in it', () => {
    const run = folders.start({ profile: 'run', folders: ['/w', '/v'] });

    expect(run.path).toBe(path.join(storage, 'runs', run.id));
    expect(run.processFolder(2)).toBe(path.join(run.path, 'p2'));
    expect(run.startedAt).toBe(START);
    expect(readRecord(run.id)).toEqual({ profile: 'run', folders: ['/w', '/v'] });
  });

  it('gives run ids that sort by start time, also within one millisecond', () => {
    const ids = [finishedRun(), finishedRun()];
    const sameMoment = [folders.start({ profile: 'run', folders: [] }).id, folders.start({ profile: 'run', folders: [] }).id];

    expect([...ids, ...sameMoment]).toEqual([...ids, ...sameMoment].sort());
    expect(new Set([...ids, ...sameMoment]).size).toBe(4);
  });

  it('writes the written reports into run.json when the run ends', () => {
    const run = folders.start({ profile: 'coverage', folders: ['/w'] });
    folders.end(run.id, [{ format: 'html', path: '/w/r.html', name: 'HTML report', folder: '/w' }]);

    expect(readRecord(run.id)).toEqual({
      profile: 'coverage',
      folders: ['/w'],
      reports: [{ format: 'html', path: '/w/r.html', name: 'HTML report', folder: '/w' }],
    });
  });

  it('returns why run.json could not be written at the end instead of throwing, so the run still ends', () => {
    const run = folders.start({ profile: 'run', folders: ['/w'] });
    const record = path.join(storage, 'runs', run.id, 'run.json');
    chmodSync(record, 0o444);
    try {
      let failure: string | undefined;
      expect(() => {
        failure = folders.end(run.id, []);
      }).not.toThrow();
      expect(failure).toMatch(/run\.json/);
    } finally {
      chmodSync(record, 0o644);
    }
  });

  it('returns nothing when run.json was written', () => {
    const run = folders.start({ profile: 'run', folders: ['/w'] });

    expect(folders.end(run.id, [])).toBeUndefined();
  });

  it('keeps the 5 most recently started runs, counting the new one', () => {
    const ids = [finishedRun(), finishedRun(), finishedRun(), finishedRun(), finishedRun(), finishedRun()];

    expect(runIds()).toEqual(ids.slice(1));
  });

  it('keeps a run in progress', () => {
    clock += 1000;
    const running = folders.start({ profile: 'run', folders: ['/w'] });
    const later = [finishedRun(), finishedRun(), finishedRun(), finishedRun(), finishedRun()];

    expect(runIds()).toEqual([running.id, ...later]);
  });

  it("keeps each workspace folder's latest coverage run that lists a report", () => {
    const coverageW = finishedRun('coverage', [{ folder: '/w' }]);
    finishedRun('coverage', [{ folder: '/v' }]);
    const coverageV = finishedRun('coverage', [{ folder: '/v' }]);
    finishedRun('coverage');
    const later = [finishedRun(), finishedRun(), finishedRun(), finishedRun(), finishedRun()];

    expect(runIds()).toEqual([coverageW, coverageV, ...later]);
  });

  it('deletes a run folder with no readable run.json like any other old run', () => {
    mkdirSync(path.join(storage, 'runs', '00000000T000000000Z'), { recursive: true });
    writeFileSync(path.join(storage, 'runs', '00000000T000000000Z', 'run.json'), '{ broken');
    const ids = [finishedRun(), finishedRun(), finishedRun(), finishedRun(), finishedRun()];

    expect(runIds()).toEqual(ids);
  });
});

describe('writtenReportPath (S5 criterion 7)', () => {
  let cwd: string;
  const started = START;

  beforeEach(() => {
    cwd = path.join(storage, 'project');
    mkdirSync(path.join(cwd, 'runtime'), { recursive: true });
  });

  function file(at: string, modifiedAt: number): string {
    writeFileSync(at, '<html></html>');
    utimesSync(at, modifiedAt / 1000, modifiedAt / 1000);
    return at;
  }

  it('takes the announced path when it was modified at or after the run start floored to the second', () => {
    const report = file(path.join(storage, 'report.html'), Date.UTC(2026, 11, 24, 3, 47, 5, 0));

    expect(writtenReportPath({ path: report }, cwd, started)).toBe(report);
  });

  it('counts a file modified before that second as not written', () => {
    const report = file(path.join(storage, 'report.html'), Date.UTC(2026, 11, 24, 3, 47, 4, 0));

    expect(writtenReportPath({ path: report }, cwd, started)).toBeUndefined();
  });

  it('counts a missing file as not written', () => {
    expect(writtenReportPath({ path: path.join(storage, 'none.html') }, cwd, started)).toBeUndefined();
  });

  it('falls back to relativePath under the process working directory', () => {
    file(path.join(cwd, 'runtime', 'index.html'), START + 2000);

    expect(writtenReportPath({ path: '/container/app/runtime/index.html', relativePath: 'runtime/index.html' }, cwd, started)).toBe(
      path.join(cwd, 'runtime', 'index.html'),
    );
  });
});
