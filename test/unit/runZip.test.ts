import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import * as path from 'node:path';
import { strToU8, zipSync } from 'fflate';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { RunFolders, type RunStart } from '../../src/testo/runFolders';
import { replayReports } from '../../src/testo/runReplay';
import { exportFailedMessage, exportFileName, exportRun, exportedMessage, importRun, NO_RUN } from '../../src/testo/runZip';

let work: string;
let storage: string;
let folders: RunFolders;

const START = Date.UTC(2026, 11, 24, 3, 47, 5, 250);
const RUN_START: RunStart = { profile: 'run', folders: ['/w'], label: 'All tests', request: 'all', versions: { extension: '0.0.1' } };
const ENDING = { processes: [], counts: {}, cancelled: false, reports: [] } as const;

beforeEach(() => {
  work = mkdtempSync(path.join(tmpdir(), 'testo-zip-'));
  storage = path.join(work, 'storage');
  folders = new RunFolders(storage, () => START);
});

afterEach(() => {
  rmSync(work, { recursive: true, force: true });
});

/** A complete run with an output log and a directory report under `reports/`. */
function recordedRun(): string {
  const run = folders.start(RUN_START);
  writeFileSync(path.join(run.path, 'output.log'), '{"e":"runStart","t":0}\n');
  mkdirSync(path.join(run.path, 'reports', 'coverage-xml'), { recursive: true });
  writeFileSync(path.join(run.path, 'reports', 'cobertura.xml'), '<coverage/>');
  writeFileSync(path.join(run.path, 'reports', 'coverage-xml', 'index.xml'), '<phpunit/>');
  folders.end(run.id, ENDING, 10);
  return run.id;
}

function zipOf(entries: Record<string, string>): string {
  const file = path.join(work, `in-${String(readdirSync(work).length)}.zip`);
  writeFileSync(file, zipSync(Object.fromEntries(Object.entries(entries).map(([name, text]) => [name, strToU8(text)]))));
  return file;
}

const completeRecord = (format = 1): string =>
  JSON.stringify({ format, ...RUN_START, startedAt: START, retention: 'auto', processes: [], counts: {}, cancelled: false, endedAt: START + 1 });

/** What is left under the storage folder besides `runs/`: a failed import leaves no staging folder there. */
const leftovers = (): string[] => (existsSync(storage) ? readdirSync(storage) : []).filter((name) => name !== 'runs');

describe('export file name (S7 criterion 20, KT:TestoRunArchiveTest.kt:85,91)', () => {
  it('replaces each run of characters outside [A-Za-z0-9._-] by - and adds the start time', () => {
    expect(exportFileName('All tests: unit / db', 1_700_000_000_000)).toBe('All-tests-unit-db-1700000000000.zip');
  });

  it('names a run whose label has no allowed character testo-run', () => {
    expect(exportFileName('', 42)).toBe('testo-run-42.zip');
    expect(exportFileName('« »', 42)).toBe('testo-run-42.zip');
  });

  it('words the export notices as the spec does', () => {
    expect(exportedMessage('/tmp/a.zip')).toBe('Testo run exported to /tmp/a.zip');
    expect(exportFailedMessage('disk full')).toBe('Could not export the Testo run: disk full.');
    expect(NO_RUN).toBe('That archive holds no Testo run.');
  });
});

describe('export and import (S7 criteria 20–22, KT:TestoRunArchiveTest.kt:24,46)', { timeout: 30_000 }, () => {
  it('brings a run back with every file, locked, under a free name next to the original', () => {
    const id = recordedRun();
    const zip = path.join(work, 'out', 'run.zip');

    expect(exportRun(folders.pathOf(id), zip)).toEqual({ kind: 'exported' });
    const imported = importRun(storage, zip, () => START + 5);

    expect(imported).toEqual({ kind: 'imported', id: `${id}-2`, path: path.join(storage, 'runs', `${id}-2`) });
    const back = path.join(storage, 'runs', `${id}-2`);
    expect(readFileSync(path.join(back, 'output.log'), 'utf8')).toBe('{"e":"runStart","t":0}\n');
    expect(readFileSync(path.join(back, 'reports', 'cobertura.xml'), 'utf8')).toBe('<coverage/>');
    expect(readFileSync(path.join(back, 'reports', 'coverage-xml', 'index.xml'), 'utf8')).toBe('<phpunit/>');
    expect(folders.manifestOf(`${id}-2`)?.retention).toBe('locked');
    expect(folders.list().map((run) => run.id).sort()).toEqual([id, `${id}-2`]);
    expect(leftovers()).toEqual([]);
  });

  it('points the report buttons of an imported run at its own folder, for a report written in p0/ too', () => {
    const run = folders.start(RUN_START);
    const html = path.join(run.processFolder(0), 'html', 'index.html');
    mkdirSync(path.dirname(html), { recursive: true });
    writeFileSync(html, '<html>');
    folders.end(run.id, { ...ENDING, reports: [{ format: 'html', path: html, name: 'HTML report', folder: '/w' }] }, 10);
    const zip = path.join(work, 'run.zip');
    exportRun(run.path, zip);

    const imported = importRun(storage, zip, () => START + 5);

    const back = imported.kind === 'imported' ? imported.path : '';
    const paths = replayReports(folders.manifestOf(path.basename(back))?.reports ?? [], back)
      .buttons('Reveal')
      .map((button) => button.path);
    expect(paths).toEqual([path.join(back, 'p0', 'html', 'index.html')]);
    expect(existsSync(paths[0] ?? '')).toBe(true);
  });

  it('keeps only the reports whose copy lies in the imported run folder, their path in it', () => {
    const report = { format: 'html', path: 'C:/Windows/System32/calc.exe', name: 'HTML report', folder: '/w' };
    const record = {
      ...(JSON.parse(completeRecord()) as Record<string, unknown>),
      reports: [report, { ...report, copy: '../../x/index.html' }, { ...report, copy: 'reports/html/index.html' }],
    };

    const imported = importRun(storage, zipOf({ 'run.json': JSON.stringify(record) }), () => START);

    const back = imported.kind === 'imported' ? imported.path : '';
    expect(folders.manifestOf(path.basename(back))?.reports).toEqual([
      { ...report, path: path.join(back, 'reports', 'html', 'index.html'), copy: 'reports/html/index.html' },
    ]);
  });

  it('takes -3 when -2 is taken too', () => {
    const id = recordedRun();
    const zip = path.join(work, 'run.zip');
    exportRun(folders.pathOf(id), zip);
    importRun(storage, zip, () => START + 5);

    expect(importRun(storage, zip, () => START + 6)).toMatchObject({ kind: 'imported', id: `${id}-3` });
  });

  it('imports into an empty storage folder under the id of its start time', () => {
    const imported = importRun(storage, zipOf({ 'run.json': completeRecord() }), () => START);

    expect(imported).toMatchObject({ kind: 'imported', id: '20261224T034705250Z' });
  });

  it('keeps every field of run.json but the retention, such as the container launch of a process (#511)', () => {
    const container = { prefix: ['docker', 'compose', 'exec', 'php'], mappings: [{ host: '/w', container: '/app' }], echo: 'php vendor/bin/testo', cwd: '/app' };
    const record = { ...(JSON.parse(completeRecord()) as Record<string, unknown>), processes: [{ folder: 'w', cwd: '/w', command: ['php'], exitCode: 0, container }] };

    const imported = importRun(storage, zipOf({ 'run.json': JSON.stringify(record) }), () => START);

    expect(imported.kind).toBe('imported');
    const id = imported.kind === 'imported' ? imported.id : '';
    expect(JSON.parse(readFileSync(path.join(storage, 'runs', id, 'run.json'), 'utf8'))).toEqual({ ...record, retention: 'locked' });
  });

  it('skips entries that would land outside the staging folder', () => {
    const zip = zipOf({ '../escaped.txt': 'nope', '../../escaped.txt': 'nope', 'run.json': completeRecord() });

    const imported = importRun(storage, zip, () => START);

    expect(imported.kind).toBe('imported');
    expect(existsSync(path.join(storage, 'escaped.txt'))).toBe(false);
    expect(existsSync(path.join(work, 'escaped.txt'))).toBe(false);
    expect(existsSync(path.join(storage, 'runs', 'escaped.txt'))).toBe(false);
  });

  it('refuses a truncated zip and leaves nothing behind', () => {
    const whole = readFileSync(zipOf({ 'run.json': completeRecord() }));
    const truncated = path.join(work, 'truncated.zip');
    writeFileSync(truncated, whole.subarray(0, whole.length - 10));

    expect(importRun(storage, truncated, () => START)).toEqual({ kind: 'none' });
    expect(leftovers()).toEqual([]);
    expect(existsSync(path.join(storage, 'runs')) ? readdirSync(path.join(storage, 'runs')) : []).toEqual([]);
  });

  it('refuses a zip with no run.json, or one of a run that did not end', () => {
    const incomplete = JSON.stringify({ format: 1, ...RUN_START, startedAt: START, retention: 'auto' });

    expect(importRun(storage, zipOf({ 'output.log': '' }), () => START)).toEqual({ kind: 'none' });
    expect(importRun(storage, zipOf({ 'run.json': incomplete }), () => START)).toEqual({ kind: 'none' });
    expect(leftovers()).toEqual([]);
  });

  it('refuses a run of a newer format', () => {
    expect(importRun(storage, zipOf({ 'run.json': completeRecord(2) }), () => START)).toEqual({ kind: 'newer' });
    expect(leftovers()).toEqual([]);
  });

  it('refuses a zip that unpacks to more than the cap and leaves nothing behind', () => {
    const zip = zipOf({ 'run.json': completeRecord(), 'output.log': 'x'.repeat(4_000) });

    expect(importRun(storage, zip, () => START, { bytes: 4_000, entries: 10 })).toEqual({ kind: 'none' });
    expect(leftovers()).toEqual([]);
  });

  it('refuses a zip of more entries than the cap', () => {
    const entries: Record<string, string> = { 'run.json': completeRecord() };
    for (let n = 0; n < 3; n++) {
      entries[`f/${String(n)}`] = '';
    }

    expect(importRun(storage, zipOf(entries), () => START, { bytes: 100_000, entries: 3 })).toEqual({ kind: 'none' });
    expect(importRun(storage, zipOf(entries), () => START, { bytes: 100_000, entries: 4 }).kind).toBe('imported');
    expect(leftovers()).toEqual([]);
  });

  it('removes the staging folder an interrupted import left an hour ago or more, and keeps a newer one', () => {
    const stale = path.join(storage, `import-${String(START - 3_600_000)}`);
    const fresh = path.join(storage, `import-${String(START - 60_000)}`);
    mkdirSync(stale, { recursive: true });
    mkdirSync(fresh, { recursive: true });

    importRun(storage, zipOf({ 'run.json': completeRecord() }), () => START);

    expect(leftovers()).toEqual([path.basename(fresh)]);
  });

  it('imports while another run is in progress', () => {
    const zip = zipOf({ 'run.json': completeRecord() });
    folders.start(RUN_START);

    expect(importRun(storage, zip, () => START).kind).toBe('imported');
    expect(folders.running).toBe(true);
  });

  it('reports why an export failed', () => {
    const id = recordedRun();
    const target = path.join(work, 'a-folder');
    mkdirSync(target);

    const result = exportRun(folders.pathOf(id), target);

    expect(result.kind).toBe('failed');
  });
});
