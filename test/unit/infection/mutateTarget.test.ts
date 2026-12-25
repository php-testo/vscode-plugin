import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mutatablePaths, mutateRefusal, mutateSourceRun, readMutateSource, mutateTarget, mutationFilterFor, type MutateSource } from '../../../src/testo/infection/mutateTarget';
import type { RunManifest } from '../../../src/testo/runManifest';
import type { ListedRun } from '../../../src/testo/runFolders';

describe('mutationFilterFor (spec S9, criterion 2; KT:TestoInfectionTest.kt:120-131)', () => {
  const sources = ['src/A.php', 'src/Sub/C.php', 'lib/B.php'];
  const covered = ['D:/p/src/A.php', 'D:/p/src/Sub/C.php', 'D:/p/lib/B.php'];

  it('turns a file or directory picked on the host into the filter the coverage spells', () => {
    expect(mutationFilterFor('D:\\p\\src\\Sub\\C.php', false, covered, sources)).toBe('src/Sub/C.php');
    expect(mutationFilterFor('D:/p/src/Sub', true, covered, sources)).toBe('src/Sub/');
    expect(mutationFilterFor('D:/p/src/', true, covered, sources)).toBe('src/');
    expect(mutationFilterFor('D:/p', true, covered, sources)).toBe('');
    expect(mutationFilterFor('D:/p/tests', true, covered, sources)).toBeUndefined();
    expect(mutationFilterFor('D:/p/src/D.php', false, covered, sources)).toBeUndefined();
  });

  it('matches a folder whose drive VS Code spells in lower case on a Windows host (#508 review of c4413db, point 1)', () => {
    expect(mutationFilterFor('d:\\p\\src\\Sub', true, covered, sources, true)).toBe('src/Sub/');
    expect(mutationFilterFor('d:/p/src/Sub', true, covered, sources, false)).toBeUndefined();
  });
});

const RUNS = path.join('/ws', '.testo', 'runs');

function run(id: string, overrides: Partial<RunManifest> = {}): ListedRun {
  const manifest: RunManifest = {
    format: 1,
    profile: 'coverage',
    folders: ['/ws'],
    label: `Run ${id}`,
    startedAt: Number(id),
    request: 'all',
    versions: { extension: '0.1.0' },
    retention: 'auto',
    processes: [{ folder: 'ws', cwd: '/ws', command: ['php', 'vendor/bin/testo'], exitCode: 0 }],
    counts: { passed: 1 },
    reports: [],
    cancelled: false,
    endedAt: Number(id) + 1,
    ...overrides,
  };
  return { id, path: path.join(RUNS, id), manifest };
}

/** A run still going: its manifest has no `endedAt`. */
function unfinished(id: string): ListedRun {
  const { manifest } = run(id);
  return { id, path: path.join(RUNS, id), manifest: { format: manifest.format, profile: manifest.profile, folders: manifest.folders, label: manifest.label, startedAt: manifest.startedAt, request: manifest.request, versions: manifest.versions, retention: manifest.retention, ...(manifest.processes === undefined ? {} : { processes: manifest.processes }) } };
}

/** Every process folder of the runs named here holds both reports. */
function reportsOf(...ids: string[]): (file: string) => boolean {
  const files = new Set(ids.flatMap((id) => [0, 1].flatMap((index) => {
    const folder = path.join(RUNS, id, `p${String(index)}`);
    return [path.join(folder, 'coverage-xml', 'index.xml'), path.join(folder, 'junit.xml')];
  })));
  return (file) => files.has(file);
}

describe('mutateSourceRun (spec S9, criterion 2, Q7)', () => {
  it('takes the newest complete coverage or mutation run of the folder whose process is ready', () => {
    const runs = [run('100'), run('300', { profile: 'mutation' }), run('200')];

    expect(mutateSourceRun(runs, 'ws', reportsOf('100', '200', '300'))).toEqual({
      runFolder: path.join(RUNS, '300'),
      processIndex: 0,
      label: 'Run 300',
      coverageXml: path.join(RUNS, '300', 'p0', 'coverage-xml'),
    });
  });

  it('passes over runs of another profile, unfinished, cancelled, failed or without reports', () => {
    const runs = [
      run('100'),
      run('200', { profile: 'run' }),
      unfinished('300'),
      run('400', { cancelled: true }),
      run('500', { processes: [{ folder: 'ws', cwd: '/ws', command: [], exitCode: 1 }] }),
      run('600'),
    ];

    expect(mutateSourceRun(runs, 'ws', reportsOf('100', '200', '300', '400', '500'))?.runFolder).toBe(path.join(RUNS, '100'));
  });

  it('finds the process of the folder in a run of several folders', () => {
    const runs = [run('100', {
      folders: ['/a', '/ws'],
      processes: [
        { folder: 'a', cwd: '/a', command: [], exitCode: 1 },
        { folder: 'ws', cwd: '/ws', command: [], exitCode: 0 },
      ],
    })];

    expect(mutateSourceRun(runs, 'ws', reportsOf('100'))?.processIndex).toBe(1);
  });

  it('passes over a run that gave the folder two processes (criterion 1)', () => {
    const two = { folder: 'ws', cwd: '/ws', command: [], exitCode: 0 };
    const runs = [run('100'), run('200', { processes: [two, two] })];

    expect(mutateSourceRun(runs, 'ws', reportsOf('100', '200'))?.runFolder).toBe(path.join(RUNS, '100'));
  });

  it('finds nothing for a folder no run covered', () => {
    expect(mutateSourceRun([run('100')], 'other', reportsOf('100'))).toBeUndefined();
  });
});

const SOURCE: MutateSource = {
  runFolder: path.join(RUNS, '100'),
  processIndex: 0,
  label: 'MathTest',
  sources: ['src/A.php', 'src/Sub/C.php'],
  root: '/app',
  coveredFiles: ['/ws/src/A.php', '/ws/src/Sub/C.php'],
};

describe('mutateTarget (spec S9, criteria 2, 7; KI:TestoCoverageMutation.kt:44-69)', () => {
  it('narrows a file to the path filter under the coverage root, named by the file', () => {
    expect(mutateTarget(SOURCE, '/ws/src/Sub/C.php', false)).toEqual({
      runFolder: SOURCE.runFolder,
      processIndex: 0,
      filter: '#/app/src/Sub/C\\.php#',
      name: 'C.php',
      title: 'MathTest · C.php',
    });
  });

  it('narrows a folder with a trailing slash', () => {
    expect(mutateTarget(SOURCE, '/ws/src/Sub', true)?.filter).toBe('#/app/src/Sub/#');
  });

  it('runs a folder that holds all the coverage without a filter, under the run title', () => {
    expect(mutateTarget(SOURCE, '/ws', true)).toEqual({ runFolder: SOURCE.runFolder, processIndex: 0, name: 'ws', title: 'MathTest' });
  });

  it('offers nothing for a file or folder the run did not cover', () => {
    expect(mutateTarget(SOURCE, '/ws/src/B.php', false)).toBeUndefined();
    expect(mutateTarget(SOURCE, '/ws/tests', true)).toBeUndefined();
  });
});

describe('mutatablePaths (spec S9, criterion 2: where the menus show)', () => {
  it('lists each covered file and every folder above it up to the workspace folder', () => {
    expect(mutatablePaths(SOURCE, '/ws').sort()).toEqual(['/ws', '/ws/src', '/ws/src/A.php', '/ws/src/Sub', '/ws/src/Sub/C.php'].map((each) => path.normalize(each)).sort());
  });

  it('leaves out covered files outside the workspace folder', () => {
    expect(mutatablePaths({ ...SOURCE, coveredFiles: ['/elsewhere/A.php'] }, '/ws')).toEqual([]);
  });
});

describe('readMutateSource (spec S9, criterion 2)', () => {
  let temp = '';
  beforeEach(() => {
    temp = mkdtempSync(path.join(tmpdir(), 'testo-mutate-'));
  });
  afterEach(() => {
    rmSync(temp, { recursive: true, force: true });
  });

  function writeIndex(project: string): string {
    const coverageXml = path.join(temp, 'coverage-xml');
    mkdirSync(coverageXml, { recursive: true });
    writeFileSync(path.join(coverageXml, 'index.xml'), [
      '<?xml version="1.0"?>',
      '<phpunit xmlns="https://schema.phpunit.de/coverage/1.0">',
      `  <project ${project}>`,
      '    <directory name="/">',
      '      <file name="A.php" href="src/A.php.xml"><totals><lines total="4" executed="2"/></totals></file>',
      '      <file name="B.php" href="src/B.php.xml"><totals><lines total="3" executed="0"/></totals></file>',
      '    </directory>',
      '  </project>',
      '</phpunit>',
    ].join('\n'));
    return coverageXml;
  }

  it('reads the covered sources and maps them to the host under the coverage root', () => {
    const coverageXml = writeIndex('source="/app"');
    const found = { runFolder: '/runs/1', processIndex: 0, label: 'MathTest', coverageXml };

    expect(readMutateSource(found, (file) => file.replace(/^\/app/, '/ws'))).toEqual({
      runFolder: '/runs/1',
      processIndex: 0,
      label: 'MathTest',
      sources: ['src/A.php'],
      root: '/app',
      coveredFiles: ['/ws/src/A.php'],
    });
  });

  it('knows no host file when the index names no root, or a file the mappings do not reach', () => {
    const coverageXml = writeIndex('name="x"');
    const found = { runFolder: '/runs/1', processIndex: 0, label: 'MathTest', coverageXml };

    expect(readMutateSource(found, (file) => file)?.coveredFiles).toEqual([]);
    expect(readMutateSource({ ...found, coverageXml: writeIndex('source="/app"') }, () => undefined)?.coveredFiles).toEqual([]);
  });

  it('reads nothing from a missing index', () => {
    expect(readMutateSource({ runFolder: '/runs/1', processIndex: 0, label: 'x', coverageXml: path.join(temp, 'none') }, (file) => file)).toBeUndefined();
  });
});

describe('mutateRefusal (spec S9, criteria 2, 3)', () => {
  it('gives criterion 3\'s hint when the folder has no ready run, and names the run that covers nothing there', () => {
    expect(mutateRefusal('C.php', undefined)).toBe('Mutation testing: C.php. Mutation testing starts from a finished run with Coverage and the coverage-xml and JUnit reports on.');
    expect(mutateRefusal('tests', 'MathTest')).toBe('Mutation testing: tests. The run MathTest covered nothing there.');
  });
});
