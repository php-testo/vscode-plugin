import { describe, expect, it } from 'vitest';
import { endedManifest, readManifest, startManifest, type RunManifest } from '../../src/testo/runManifest';

const STARTED = startManifest({
  profile: 'debug',
  folders: ['/w'],
  label: 'UserTest and 2 more',
  startedAt: 1_700_000_000_000,
  request: { include: ['w/tests/UserTest.php::\\UserTest'], exclude: [] },
  versions: { extension: '0.0.1', testo: '0.10.41' },
});

describe('startManifest (S7 criterion 2)', () => {
  it('writes format 1, the profile id, label, start, request, versions and retention auto, and is not complete', () => {
    expect(STARTED).toEqual({
      format: 1,
      profile: 'debug',
      folders: ['/w'],
      label: 'UserTest and 2 more',
      startedAt: 1_700_000_000_000,
      request: { include: ['w/tests/UserTest.php::\\UserTest'], exclude: [] },
      versions: { extension: '0.0.1', testo: '0.10.41' },
      retention: 'auto',
    });
  });
});

describe('endedManifest (S7 criterion 3)', () => {
  it('adds the processes, counts, verdict, reports, cancelled and endedAt, keeping what the start wrote', () => {
    const ended = endedManifest(STARTED, {
      processes: [{ folder: 'w', cwd: '/w', command: ['php', 'vendor/bin/testo'], exitCode: 1 }],
      counts: { passed: 3, failed: 1 },
      verdict: 'failure',
      reports: [{ format: 'html', path: '/s/r.html', name: 'HTML report', folder: '/w' }],
      cancelled: false,
      endedAt: 1_700_000_004_000,
    });

    expect(ended).toMatchObject({ ...STARTED, cancelled: false, endedAt: 1_700_000_004_000, verdict: 'failure', counts: { passed: 3, failed: 1 } });
    expect(ended.processes).toHaveLength(1);
  });
});

describe('readManifest (S7 criteria 3, 16)', () => {
  it('reads back a started and an ended manifest; only the ended one is complete', () => {
    const ended: RunManifest = endedManifest(STARTED, { processes: [], counts: {}, reports: [], cancelled: true, endedAt: 1_700_000_001_000 });

    expect(readManifest(JSON.stringify(STARTED))).toEqual({ kind: 'manifest', manifest: STARTED, complete: false });
    expect(readManifest(JSON.stringify(ended))).toEqual({ kind: 'manifest', manifest: ended, complete: true });
  });

  it('tells a newer format apart from a file that is not a manifest', () => {
    expect(readManifest(JSON.stringify({ ...STARTED, format: 2 }))).toEqual({ kind: 'newer' });
    expect(readManifest('{')).toEqual({ kind: 'invalid' });
    expect(readManifest(JSON.stringify({ ...STARTED, label: 7 }))).toEqual({ kind: 'invalid' });
  });

  it('reads the copy of a report (criterion 5) and refuses a copy that is no string', () => {
    const report = { format: 'junit', path: '/b/junit.xml', name: 'JUnit report', folder: '/w', copy: 'reports/junit.xml' };
    const ended = endedManifest(STARTED, { processes: [], counts: {}, reports: [report], cancelled: false, endedAt: 1_700_000_001_000 });

    expect(readManifest(JSON.stringify(ended))).toEqual({ kind: 'manifest', manifest: ended, complete: true });
    expect(readManifest(JSON.stringify({ ...ended, reports: [{ ...report, copy: 3 }] }))).toEqual({ kind: 'invalid' });
  });

  it('reads the container record of a process (S10 criterion 24) and refuses a malformed one', () => {
    const container = { prefix: ['docker', 'exec', '-w', '${containerCwd}', 'c1'], mappings: [{ host: 'd:/p', container: '/app' }], echo: 'docker exec -w /app c1 php x', cwd: '/app' };
    const process = { folder: 'p', cwd: 'd:/p', command: ['docker', 'exec', '-w', '/app', 'c1', 'php', 'x'], exitCode: 0, container };
    const ended = endedManifest(STARTED, { processes: [process], counts: {}, reports: [], cancelled: false, endedAt: 1_700_000_001_000 });

    expect(readManifest(JSON.stringify(ended))).toEqual({ kind: 'manifest', manifest: ended, complete: true });
    expect(readManifest(JSON.stringify({ ...ended, processes: [{ ...process, container: { ...container, cwd: 3 } }] }))).toEqual({ kind: 'invalid' });
    expect(readManifest(JSON.stringify({ ...ended, processes: [{ ...process, container: { ...container, mappings: [{ host: 'd:/p' }] } }] }))).toEqual({ kind: 'invalid' });
  });

  it('reads the named profile a run used besides its profile id (S11 criterion 24) and refuses a name that is no string', () => {
    const named = startManifest({ ...STARTED, profileName: 'Db' });

    expect(named.profileName).toBe('Db');
    expect(readManifest(JSON.stringify(named))).toEqual({ kind: 'manifest', manifest: named, complete: false });
    expect(readManifest(JSON.stringify({ ...named, profileName: 3 }))).toEqual({ kind: 'invalid' });
  });

  it('reads the active preset file of each folder a built-in run used (S14 criterion 12), refusing other shapes', () => {
    const preset = startManifest({ ...STARTED, presets: { '/w': '.run/Unit.run.xml' } });

    expect(readManifest(JSON.stringify(preset))).toEqual({ kind: 'manifest', manifest: preset, complete: false });
    expect(readManifest(JSON.stringify({ ...preset, presets: { '/w': 3 } }))).toEqual({ kind: 'invalid' });
    expect(readManifest(JSON.stringify({ ...preset, presets: 'Unit' }))).toEqual({ kind: 'invalid' });
  });

  it('reads a run.json that S5 wrote, with no format, as not a manifest', () => {
    expect(readManifest(JSON.stringify({ profile: 'run', folders: ['/w'] }))).toEqual({ kind: 'invalid' });
  });
});

describe('readManifest: a CodeLens scope (S7 0.6, criterion 2)', () => {
  it('reads back a recorded scope and refuses one of an unknown kind', () => {
    const scoped = startManifest({ ...STARTED, request: { scope: { kind: 'suite', config: 'testo.php', suite: 'Unit' }, folder: 'w' } });

    expect(readManifest(JSON.stringify(scoped))).toMatchObject({ kind: 'manifest', manifest: { request: { folder: 'w', scope: { suite: 'Unit' } } } });
    expect(readManifest(JSON.stringify({ ...scoped, request: { scope: { kind: 'file' }, folder: 'w' } }))).toEqual({ kind: 'invalid' });
  });

  it('reads back a run with arguments (spec S8, criterion 16) and refuses arguments that are not strings', () => {
    const scoped = startManifest({ ...STARTED, request: { scope: { kind: 'arguments', arguments: ['--group', 'a b'] }, folder: 'w' } });

    expect(readManifest(JSON.stringify(scoped))).toMatchObject({ kind: 'manifest', manifest: { request: { scope: { arguments: ['--group', 'a b'] } } } });
    expect(readManifest(JSON.stringify({ ...scoped, request: { scope: { kind: 'arguments', arguments: [1] }, folder: 'w' } }))).toEqual({ kind: 'invalid' });
  });
});
