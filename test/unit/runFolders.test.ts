import { chmodSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { CLEAR_CHOICES, CLEAR_QUESTION, clearMode, reportCandidates, RunFolders, writtenReportPath, type RunStart } from '../../src/testo/runFolders';
import type { HistoryProfile } from '../../src/testo/retention';

let storage: string;
let clock: number;
let folders: RunFolders;

const START = Date.UTC(2026, 11, 24, 3, 47, 5, 250);
const DAY = 24 * 3_600_000;

beforeEach(() => {
  storage = mkdtempSync(path.join(tmpdir(), 'testo-runs-'));
  clock = START;
  folders = new RunFolders(storage, () => clock);
});

afterEach(() => {
  rmSync(storage, { recursive: true, force: true });
});

const runIds = (): string[] => readdirSync(path.join(storage, 'runs')).sort();
const readRecord = (id: string): Record<string, unknown> => JSON.parse(readFileSync(path.join(storage, 'runs', id, 'run.json'), 'utf8')) as Record<string, unknown>;

function start(profile: HistoryProfile = 'run'): RunStart {
  return { profile, folders: ['/w'], label: 'All tests', request: 'all', versions: { extension: '0.0.1' } };
}

const ENDING = { processes: [], counts: {}, cancelled: false } as const;

/** Starts and ends a run, one second after the one before, keeping the newest [keep]. */
function finishedRun(profile: HistoryProfile = 'run', reports: { folder: string }[] = [], keep = 5): string {
  clock += 1000;
  const run = folders.start(start(profile));
  folders.end(run.id, { ...ENDING, reports: reports.map((report) => ({ format: 'html', path: '/x.html', name: 'HTML report', ...report })) }, keep);
  return run.id;
}

// Each test makes and deletes run folders on disk: under a loaded machine one took 8.5 s, past vitest's 5 s.
describe('RunFolders (S5 criterion 5, S7 criteria 2, 3, 7)', { timeout: 30_000 }, () => {
  it('creates runs/<run id>/ with the started run.json, and process folders p<N> in it', () => {
    const run = folders.start(start());

    expect(run.path).toBe(path.join(storage, 'runs', run.id));
    expect(run.processFolder(2)).toBe(path.join(run.path, 'p2'));
    expect(run.startedAt).toBe(START);
    expect(readRecord(run.id)).toEqual({ format: 1, ...start(), startedAt: START, retention: 'auto' });
  });

  it('gives run ids that sort by start time, also within one millisecond', () => {
    const ids = [finishedRun(), finishedRun()];
    const sameMoment = [folders.start(start()).id, folders.start(start()).id];

    expect([...ids, ...sameMoment]).toEqual([...ids, ...sameMoment].sort());
    expect(new Set([...ids, ...sameMoment]).size).toBe(4);
  });

  it('completes run.json at the end with the ending and endedAt, leaving no temporary file', () => {
    const run = folders.start(start('coverage'));
    clock += 4000;
    const reports = [{ format: 'html', path: '/w/r.html', name: 'HTML report', folder: '/w' }];
    folders.end(run.id, { ...ENDING, verdict: 'success', reports }, 10);

    expect(readRecord(run.id)).toMatchObject({ profile: 'coverage', reports, verdict: 'success', cancelled: false, endedAt: START + 4000 });
    expect(readdirSync(run.path)).toEqual(['run.json']);
  });

  it('returns why run.json could not be written at the end instead of throwing, so the run still ends', () => {
    const run = folders.start(start());
    const record = path.join(storage, 'runs', run.id, 'run.json');
    chmodSync(record, 0o444);
    chmodSync(run.path, 0o555);
    try {
      let failure: string | undefined;
      expect(() => {
        failure = folders.end(run.id, { ...ENDING, reports: [] }, 10);
      }).not.toThrow();
      expect(failure).toMatch(/run\.json/);
    } finally {
      chmodSync(run.path, 0o755);
      chmodSync(record, 0o644);
    }
  });

  it('copies a report written outside the run folder into it and records the copy (S7 criterion 5)', () => {
    const run = folders.start(start());
    const outside = path.join(storage, 'build', 'junit.xml');
    mkdirSync(path.dirname(outside), { recursive: true });
    writeFileSync(outside, '<testsuites/>');
    const report = { format: 'junit', path: outside, name: 'JUnit report', folder: '/w' };

    expect(folders.end(run.id, { ...ENDING, reports: [report] }, 10)).toBeUndefined();

    expect(readRecord(run.id)['reports']).toEqual([{ ...report, copy: 'reports/junit.xml' }]);
    expect(readFileSync(path.join(run.path, 'reports', 'junit.xml'), 'utf8')).toBe('<testsuites/>');
  });

  it('returns why a report could not be copied and still completes run.json', () => {
    const run = folders.start(start());
    const report = { format: 'junit', path: path.join(storage, 'gone.xml'), name: 'JUnit report', folder: '/w' };

    expect(folders.end(run.id, { ...ENDING, reports: [report] }, 10)).toMatch(/^Cannot copy the Testo report .*gone\.xml/);
    expect(readRecord(run.id)).toMatchObject({ reports: [report], cancelled: false });
  });

  it('ends a run whose storage folder went away, saying why, instead of throwing', () => {
    const run = folders.start(start());
    rmSync(storage, { recursive: true, force: true });

    let failure: string | undefined;
    expect(() => {
      failure = folders.end(run.id, { ...ENDING, reports: [] }, 10);
    }).not.toThrow();
    expect(failure).toMatch(/^Cannot clean up the Testo runs in .*runs: /);
  });

  it('goes on deleting the other folders when one cannot be deleted, and says why', () => {
    const busy: string[] = [];
    folders = new RunFolders(storage, () => clock, (folder) => {
      busy.push(path.basename(folder));
      if (busy.length === 1) {
        throw new Error('EBUSY: resource busy or locked');
      }
      rmSync(folder, { recursive: true, force: true });
    });
    const [first, second] = [finishedRun(), finishedRun()];
    clock += 1000;
    const run = folders.start(start());

    const failure = folders.end(run.id, { ...ENDING, reports: [] }, 1);

    expect([...busy].sort()).toEqual([first, second].sort());
    expect(failure).toMatch(/^Cannot delete the Testo run folder .*: EBUSY: resource busy or locked$/);
    expect(runIds()).toEqual([busy[0], run.id].sort());
  });

  it('leaves alone what in runs/ is no run folder: a file, a folder whose name is no run id', () => {
    finishedRun();
    mkdirSync(path.join(storage, 'runs', 'backup'));
    writeFileSync(path.join(storage, 'runs', 'notes.txt'), 'mine');
    clock += 2 * DAY;

    finishedRun();

    expect(runIds()).toContain('backup');
    expect(runIds()).toContain('notes.txt');
  });

  it('returns nothing when run.json was written', () => {
    const run = folders.start(start());

    expect(folders.end(run.id, { ...ENDING, reports: [] }, 10)).toBeUndefined();
  });

  it('deletes at the end of a run the complete runs beyond the newest keep', () => {
    const ids = [finishedRun(), finishedRun(), finishedRun(), finishedRun(), finishedRun(), finishedRun()];

    expect(runIds()).toEqual(ids.slice(1));
  });

  it('deletes nothing when a run starts', () => {
    const ids = [finishedRun(), finishedRun(), finishedRun()];
    folders.start(start());

    expect(runIds().slice(0, 3)).toEqual(ids);
  });

  it('keeps a run in progress', () => {
    clock += 1000;
    const running = folders.start(start());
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

  it('deletes a run folder with no readable run.json once it is older than 24 hours', () => {
    const broken = path.join(storage, 'runs', '20261224T034705000Z');
    mkdirSync(broken, { recursive: true });
    writeFileSync(path.join(broken, 'run.json'), '{ broken');
    finishedRun();
    expect(runIds()).toContain('20261224T034705000Z');

    clock += DAY + 1;
    finishedRun();
    expect(runIds()).not.toContain('20261224T034705000Z');
  });

  it('leaves a run of a newer format alone', () => {
    const newer = path.join(storage, 'runs', '20200101T000000000Z');
    mkdirSync(newer, { recursive: true });
    writeFileSync(path.join(newer, 'run.json'), JSON.stringify({ format: 99 }));
    finishedRun('run', [], 1);
    finishedRun('run', [], 1);

    expect(runIds()).toContain('20200101T000000000Z');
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

  it('under a prefix takes a report whatever its time, since the container clock wrote it (S10 criterion 16)', () => {
    const report = file(path.join(storage, 'report.html'), Date.UTC(2026, 11, 24, 3, 40, 0, 0));
    const container = { stagingFolder: '/app/.testo-staging/r1/p0', processFolder: undefined, toHost: (name: string): string => name };

    expect(writtenReportPath({ path: report }, cwd, started, container)).toBe(report);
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

describe('reportCandidates (S5 criterion 7, S10 criterion 16)', () => {
  it('tries the announced path, then <cwd>/<relativePath>, without a prefix', () => {
    expect(reportCandidates({ path: '/w/runtime/r.html', relativePath: 'runtime/r.html' }, '/w')).toEqual([
      '/w/runtime/r.html',
      path.join('/w', 'runtime/r.html'),
    ]);
  });

  it('under a prefix tries the staged copy in the run folder, the mapped path, the path, then <cwd>/<relativePath>', () => {
    const container = {
      stagingFolder: '/app/.testo-staging/r1/p0',
      processFolder: '/storage/runs/r1/p0',
      toHost: (name: string): string => name.replace(/^\/app(?=\/|$)/, '/w'),
    };
    expect(reportCandidates({ path: '/app/.testo-staging/r1/p0/html/report.html', relativePath: 'x.html' }, '/w', container)).toEqual([
      '/storage/runs/r1/p0/html/report.html',
      '/w/.testo-staging/r1/p0/html/report.html',
      '/app/.testo-staging/r1/p0/html/report.html',
      path.join('/w', 'x.html'),
    ]);
    expect(reportCandidates({ path: '/app/runtime/r.html' }, '/w', container)).toEqual(['/w/runtime/r.html', '/app/runtime/r.html']);
  });
});

describe('RunFolders: the history (S7 criteria 8, 9, 11)', { timeout: 30_000 }, () => {
  const listed = (): string[] => folders.list().map((run) => run.id);

  it('lists the complete runs that are not discard, newest start first, with their run.json', () => {
    const [first, second] = [finishedRun(), finishedRun('coverage')];
    folders.start(start());
    const discarded = finishedRun();
    folders.setRetention(discarded, 'discard');

    const runs = folders.list();
    expect(runs.map((run) => run.id)).toEqual([second, first]);
    expect(runs[0]).toMatchObject({ path: path.join(storage, 'runs', second), manifest: { profile: 'coverage', label: 'All tests' } });
  });

  it('sets the retention of an ended run in its run.json, leaving no temporary file', () => {
    const id = finishedRun();
    folders.setRetention(id, 'locked');

    expect(readRecord(id)).toMatchObject({ retention: 'locked', endedAt: expect.any(Number) as number });
    expect(folders.list()[0]?.manifest.retention).toBe('locked');
    expect(readdirSync(path.join(storage, 'runs', id))).toEqual(['run.json']);
  });

  it('keeps the retention of a run in progress through its end', () => {
    const run = folders.start(start());
    folders.setRetention(run.id, 'locked');
    folders.end(run.id, { ...ENDING, reports: [] }, 5);

    expect(readRecord(run.id)).toMatchObject({ retention: 'locked' });
  });

  it('returns why the retention could not be set', () => {
    expect(folders.setRetention('20200101T000000000Z', 'locked')).toMatch(/20200101T000000000Z/);
  });

  it('Delete Unlocked deletes the complete unlocked runs; Delete All the locked ones too', () => {
    const locked = finishedRun();
    folders.setRetention(locked, 'locked');
    finishedRun();
    finishedRun();

    expect(folders.clear('unlocked', new Set())).toEqual([]);
    expect(runIds()).toEqual([locked]);

    folders.clear('all', new Set());
    expect(runIds()).toEqual([]);
  });

  it('makes the run the panel shows and a run in progress discard instead of deleting them', () => {
    const shown = finishedRun();
    const running = folders.start(start());
    folders.clear('all', new Set([shown]));

    expect(runIds()).toEqual([shown, running.id]);
    expect(listed()).toEqual([]);
    folders.end(running.id, { ...ENDING, reports: [] }, 5);
    expect(runIds()).toEqual([running.id]);
  });

  it('leaves a run that ends as discard on disk, since the panel shows it, until the next run ends', () => {
    const running = folders.start(start());
    mkdirSync(running.processFolder(0));
    folders.setRetention(running.id, 'discard');
    folders.end(running.id, { ...ENDING, reports: [] }, 5);

    expect(runIds()).toEqual([running.id]);
    expect(readdirSync(running.path).sort()).toEqual(['p0', 'run.json']);
    expect(listed()).toEqual([]);

    const next = finishedRun();
    expect(runIds()).toEqual([next]);
  });

  it('leaves the discard run the panel shows on disk when another run ends, as clear() does', () => {
    const first = folders.start(start());
    const shown = folders.start(start());
    folders.setRetention(shown.id, 'discard');
    folders.end(shown.id, { ...ENDING, reports: [] }, 5, shown.id);

    folders.end(first.id, { ...ENDING, reports: [] }, 5, shown.id);
    expect(runIds()).toEqual([first.id, shown.id]);

    finishedRun();
    expect(runIds()).not.toContain(shown.id);
  });

  it('Delete Unlocked leaves a locked run alone, also when the panel shows it or it is in progress', () => {
    const shown = finishedRun();
    folders.setRetention(shown, 'locked');
    const running = folders.start(start());
    folders.setRetention(running.id, 'locked');

    folders.clear('unlocked', new Set([shown]));
    folders.end(running.id, { ...ENDING, reports: [] }, 5);

    expect(readRecord(shown)).toMatchObject({ retention: 'locked' });
    expect(readRecord(running.id)).toMatchObject({ retention: 'locked' });
    expect(listed().sort()).toEqual([shown, running.id].sort());
  });

  it("leaves a workspace folder's kept coverage run on disk and in the history", () => {
    const coverage = finishedRun('coverage', [{ folder: '/w' }]);
    finishedRun();
    folders.clear('all', new Set());

    expect(runIds()).toEqual([coverage]);
    expect(listed()).toEqual([coverage]);
  });
});

describe('the «Clear History» question (S7 criterion 9)', () => {
  it('asks the text of B:116-117 and maps each button to its mode, Cancel to none', () => {
    expect(CLEAR_QUESTION).toBe(
      'Delete the archived Testo runs of this workspace, including the reports captured with them? The run the panel shows leaves the history but keeps its files until the next cleanup.',
    );
    expect(CLEAR_CHOICES.map(clearMode)).toEqual(['unlocked', 'all']);
    expect(clearMode(undefined)).toBeUndefined();
  });
});

describe('RunFolders: a Testo run with a mutation run going (S9 criterion 27)', { timeout: 30_000 }, () => {
  let mutating: Set<string>;

  beforeEach(() => {
    mutating = new Set();
    folders = new RunFolders(storage, () => clock, undefined, (folder) => mutating.has(path.basename(folder)));
  });

  it('keeps the run beyond the newest runs while it mutates, and deletes it at the next cleanup after', () => {
    const mutated = finishedRun('coverage');
    mutating.add(mutated);
    const newer = finishedRun('run', [], 1);

    expect(runIds()).toEqual([mutated, newer]);
    mutating.delete(mutated);
    expect(folders.cleanUp(1)).toEqual([]);
    expect(runIds()).toEqual([newer]);
  });

  it('makes the run discard on Clear instead of deleting it, and deletes it once the mutation run ended', () => {
    const mutated = finishedRun('coverage');
    mutating.add(mutated);

    expect(folders.clear('all', new Set())).toEqual([]);
    expect(runIds()).toEqual([mutated]);
    expect(readRecord(mutated)).toMatchObject({ retention: 'discard' });

    mutating.delete(mutated);
    folders.cleanUp(5);
    expect(runIds()).toEqual([]);
  });
});
