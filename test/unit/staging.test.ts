import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { PathMapper } from '../../src/testo/pathMapping';
import { nodeStagingFs, outputFolder, RunStaging, stagingPaths, type StagingFs } from '../../src/testo/staging';

let root: string;
let cwd: string;
let runFolder: string;

beforeEach(() => {
  root = mkdtempSync(path.join(tmpdir(), 'testo-staging-')).replace(/\\/g, '/');
  cwd = `${root}/project`;
  runFolder = `${root}/storage/runs/r1`;
  mkdirSync(cwd, { recursive: true });
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

/** The real file system, with the copies and removals of the named paths failing. */
function failing(copies: readonly string[], removals: readonly string[]): StagingFs {
  return {
    ...nodeStagingFs,
    copyFile: (from, to) => {
      if (copies.some((name) => from.endsWith(name))) {
        throw new Error('disk full');
      }
      nodeStagingFs.copyFile(from, to);
    },
    removeFile: (file) => {
      if (removals.some((name) => file.endsWith(name))) {
        throw new Error('permission denied');
      }
      nodeStagingFs.removeFile(file);
    },
  };
}

describe('stagingPaths (S10 criteria 9, 18)', () => {
  it('puts a process under .testo-staging/<run id>/p<N>/ and its pid file beside it', () => {
    expect(stagingPaths('/w/app', 'r1', 2)).toEqual({
      root: '/w/app/.testo-staging',
      run: '/w/app/.testo-staging/r1',
      process: '/w/app/.testo-staging/r1/p2',
      pidFile: '/w/app/.testo-staging/r1/p2.pid',
    });
    expect(stagingPaths('d:/w/', 'r1', 0).root).toBe('d:/w/.testo-staging');
  });
});

describe('RunStaging', { timeout: 30_000 }, () => {
  it('makes the process folder and a .gitignore of * before a process starts (criterion 18)', () => {
    const staging = new RunStaging('r1', nodeStagingFs);
    const paths = staging.prepare(cwd, 0);
    expect(existsSync(paths.process)).toBe(true);
    expect(readFileSync(`${cwd}/.testo-staging/.gitignore`, 'utf8')).toBe('*\n');
  });

  it('removes everything after a process without outputs, the empty folders too (criterion 19)', () => {
    const staging = new RunStaging('r1', nodeStagingFs);
    const paths = staging.prepare(cwd, 0);
    writeFileSync(paths.pidFile, '42\n');
    expect(staging.readPid(cwd, 0)).toBe('42');
    expect(staging.cleanUp(cwd, 0, `${runFolder}/p0`)).toEqual([]);
    expect(existsSync(`${cwd}/.testo-staging`)).toBe(false);
  });

  it('copies staged files into <run folder>/p<N>/ before removing them', () => {
    const staging = new RunStaging('r1', nodeStagingFs);
    const paths = staging.prepare(cwd, 3);
    mkdirSync(`${paths.process}/coverage`, { recursive: true });
    writeFileSync(`${paths.process}/report.html`, 'html');
    writeFileSync(`${paths.process}/coverage/index.xml`, 'xml');
    expect(staging.cleanUp(cwd, 3, `${runFolder}/p3`)).toEqual([]);
    expect(readFileSync(`${runFolder}/p3/report.html`, 'utf8')).toBe('html');
    expect(readFileSync(`${runFolder}/p3/coverage/index.xml`, 'utf8')).toBe('xml');
    expect(existsSync(`${cwd}/.testo-staging`)).toBe(false);
  });

  it('removes staged files without copying them when the run has no folder', () => {
    const staging = new RunStaging('r1', nodeStagingFs);
    const paths = staging.prepare(cwd, 0);
    writeFileSync(`${paths.process}/report.html`, 'html');
    expect(staging.cleanUp(cwd, 0, undefined)).toEqual([]);
    expect(existsSync(`${cwd}/.testo-staging`)).toBe(false);
  });

  it('keeps a run folder another process still uses, and .testo-staging while another run is in it', () => {
    const staging = new RunStaging('r1', nodeStagingFs);
    staging.prepare(cwd, 0);
    staging.prepare(cwd, 1);
    new RunStaging('r2', nodeStagingFs).prepare(cwd, 0);
    staging.cleanUp(cwd, 0, `${runFolder}/p0`);
    expect(readdirSync(`${cwd}/.testo-staging/r1`)).toEqual(['p1']);
    staging.cleanUp(cwd, 1, `${runFolder}/p1`);
    expect(readdirSync(`${cwd}/.testo-staging`).sort()).toEqual(['.gitignore', 'r2']);
  });

  it('names a file it could not copy and goes on (criterion 20)', () => {
    const staging = new RunStaging('r1', failing(['junit.xml'], []));
    const paths = staging.prepare(cwd, 0);
    writeFileSync(`${paths.process}/junit.xml`, 'junit');
    writeFileSync(`${paths.process}/report.html`, 'html');
    expect(staging.cleanUp(cwd, 0, `${runFolder}/p0`)).toEqual(['Could not copy r1/p0/junit.xml from .testo-staging: disk full.']);
    expect(readFileSync(`${runFolder}/p0/report.html`, 'utf8')).toBe('html');
  });

  it('keeps a file it could not copy, and its folders, without a removal warning', () => {
    const staging = new RunStaging('r1', failing(['junit.xml'], []));
    const paths = staging.prepare(cwd, 0);
    mkdirSync(`${paths.process}/logs`);
    writeFileSync(`${paths.process}/logs/junit.xml`, 'junit');
    writeFileSync(paths.pidFile, '7');
    expect(staging.cleanUp(cwd, 0, `${runFolder}/p0`)).toEqual(['Could not copy r1/p0/logs/junit.xml from .testo-staging: disk full.']);
    expect(readFileSync(`${paths.process}/logs/junit.xml`, 'utf8')).toBe('junit');
    expect(existsSync(paths.pidFile)).toBe(false);
    expect(readdirSync(`${cwd}/.testo-staging`).sort()).toEqual(['.gitignore', 'r1']);
  });

  it('leaves what it cannot remove and says so once per run (criterion 25)', () => {
    const staging = new RunStaging('r1', failing([], ['.pid']));
    for (const index of [0, 1]) {
      writeFileSync(staging.prepare(cwd, index).pidFile, '7');
    }
    expect(staging.cleanUp(cwd, 0, `${runFolder}/p0`)).toEqual([
      'Could not remove r1/p0.pid from .testo-staging: permission denied. If the container runs as root, add -u <uid>:<gid> to testo.commandPrefix.',
    ]);
    expect(staging.cleanUp(cwd, 1, `${runFolder}/p1`)).toEqual([]);
    expect(existsSync(`${cwd}/.testo-staging/r1/p0.pid`)).toBe(true);
    expect(existsSync(`${cwd}/.testo-staging/r1/p0`)).toBe(false);
  });

  it('reads no pid before the wrapper wrote one', () => {
    const staging = new RunStaging('r1', nodeStagingFs);
    staging.prepare(cwd, 0);
    expect(staging.readPid(cwd, 0)).toBeUndefined();
  });
});

describe('outputFolder (criterion 18)', () => {
  const mapper = new PathMapper([{ host: 'd:/w', container: '/app' }], true);
  const staged = stagingPaths('d:/w', 'r1', 0);

  it('sends the staging folder, mapped, when the run folder is under no mapping', () => {
    expect(outputFolder('C:\\Users\\me\\storage\\runs\\r1\\p0', staged, mapper)).toBe('/app/.testo-staging/r1/p0');
  });

  it('sends the run folder, mapped, when the container reaches it', () => {
    expect(outputFolder('D:\\w\\.runs\\r1\\p0', staged, mapper)).toBe('/app/.runs/r1/p0');
  });

  it('sends the run folder as it is without a prefix', () => {
    expect(outputFolder('C:\\storage\\p0', undefined, mapper)).toBe('C:\\storage\\p0');
  });
});
