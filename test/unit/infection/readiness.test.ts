import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { assembleCoverage, coveredSourceFiles } from '../../../src/testo/infection/coverageCopy';
import { findInfection, infectionCandidates, missingHint, notFoundMessage, readiness } from '../../../src/testo/infection/readiness';
import type { ManifestProcess, RunManifest } from '../../../src/testo/runManifest';

// Cases from testo-plugin `src/test/kotlin/com/github/xepozz/testo/infection/TestoInfectionTest.kt`.
let temp: string;

beforeEach(() => {
  temp = mkdtempSync(path.join(tmpdir(), 'testo-infection-'));
});

afterEach(() => {
  rmSync(temp, { recursive: true, force: true });
});

function write(file: string, text: string): void {
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, text);
}

function manifest(fields: Partial<RunManifest>): RunManifest {
  return {
    format: 1,
    profile: 'coverage',
    folders: ['/ws'],
    label: 'All tests',
    startedAt: 1,
    request: 'all',
    versions: { extension: '0.1.0' },
    retention: 'auto',
    ...fields,
  };
}

const PROCESS: ManifestProcess = { folder: 'ws', cwd: '/ws', command: ['php', 'testo'], exitCode: 0 };
const PASSED = { processes: [PROCESS], cancelled: false, endedAt: 2 };

describe('readiness (spec S9, criterion 3)', () => {
  function reports(): string {
    const p0 = path.join(temp, 'p0');
    write(path.join(p0, 'coverage-xml', 'index.xml'), '<phpunit/>');
    write(path.join(p0, 'junit.xml'), '<testsuites/>');
    return p0;
  }

  it('is ready for a complete passing process with coverage-xml and JUnit', () => {
    const p0 = reports();
    expect(readiness(manifest(PASSED), 0, p0)).toEqual({
      kind: 'ready',
      coverageXml: path.join(p0, 'coverage-xml'),
      junit: path.join(p0, 'junit.xml'),
    });
  });

  it('wants a complete run with that process', () => {
    const p0 = reports();
    expect(readiness(undefined, 0, p0)).toEqual({ kind: 'missing', missing: 'notFinished' });
    expect(readiness(manifest({}), 0, p0)).toEqual({ kind: 'missing', missing: 'notFinished' });
    expect(readiness(manifest(PASSED), 1, p0)).toEqual({ kind: 'missing', missing: 'notFinished' });
  });

  it('wants a passing process of a run that was not cancelled', () => {
    const p0 = reports();
    const failed = { ...PASSED, processes: [{ ...PROCESS, exitCode: 1 }] };
    const killed = { ...PASSED, processes: [{ ...PROCESS, exitCode: null }] };
    expect(readiness(manifest(failed), 0, p0)).toEqual({ kind: 'missing', missing: 'notPassed' });
    expect(readiness(manifest(killed), 0, p0)).toEqual({ kind: 'missing', missing: 'notPassed' });
    expect(readiness(manifest({ ...PASSED, cancelled: true }), 0, p0)).toEqual({ kind: 'missing', missing: 'notPassed' });
  });

  it('wants both reports written', () => {
    const p0 = path.join(temp, 'p0');
    write(path.join(p0, 'junit.xml'), '<testsuites/>');
    expect(readiness(manifest(PASSED), 0, p0)).toEqual({ kind: 'missing', missing: 'reports' });
    rmSync(p0, { recursive: true });
    write(path.join(p0, 'coverage-xml', 'index.xml'), '<phpunit/>');
    expect(readiness(manifest(PASSED), 0, p0)).toEqual({ kind: 'missing', missing: 'reports' });
  });

  it('gives IDEA hint of each missing case', () => {
    expect(missingHint('notFinished')).toBe(
      'Mutation testing starts from a finished run with Coverage and the coverage-xml and JUnit reports on',
    );
    expect(missingHint('notPassed')).toBe('Mutation testing needs a run whose tests all passed');
    expect(missingHint('reports')).toBe(
      'Mutation testing needs a run with Coverage and the coverage-xml and JUnit reports on: run the tests with Coverage, or with Mutation to mutate right after they pass',
    );
  });
});

describe('findInfection (spec S9, criterion 4)', () => {
  it('looks next to testo, then under the working directory', () => {
    expect(infectionCandidates('D:\\p\\vendor\\bin\\testo', 'D:\\p\\')).toEqual([
      'D:/p/vendor/bin/infection',
      'D:/p/tools/infection/vendor/bin/infection',
      'D:/p/infection.phar',
      'D:/p/tools/infection.phar',
    ]);
    expect(findInfection('/app/vendor/bin/testo', '/app', (file) => file.startsWith('/app/tools'))).toBe(
      '/app/tools/infection/vendor/bin/infection',
    );
    expect(findInfection('/app/vendor/bin/testo', '/app', () => false)).toBeUndefined();
  });

  it('puts a testo outside vendor/bin first', () => {
    expect(infectionCandidates('/app/bin/testo', '/app')[0]).toBe('/app/bin/infection');
  });

  it('names the paths tried when Infection is not found', () => {
    expect(notFoundMessage(['/a/infection', '/a/infection.phar'])).toBe(
      'Infection is not installed where Testo looks for it:\n/a/infection\n/a/infection.phar\nInstall it with: composer require --dev infection/infection testo/bridge-infection',
    );
  });
});

const INDEX = (files: string): string =>
  [
    '<?xml version="1.0"?>',
    '<phpunit xmlns="https://schema.phpunit.de/coverage/1.0">',
    '  <project source="/app">',
    '    <directory name="/app">',
    files,
    '    </directory>',
    '  </project>',
    '</phpunit>',
  ].join('\n');

describe('coveredSourceFiles (spec S9, criterion 7)', () => {
  it('takes the index entries with an executed line', () => {
    write(
      path.join(temp, 'coverage-xml', 'index.xml'),
      INDEX(
        [
          '<file name="A.php" href="src/A.php.xml"><totals><lines total="4" executed="2"/></totals></file>',
          '<file name="B.php" href="src/B.php.xml"><totals><lines total="3" executed="0"/></totals></file>',
          '<directory name="Sub">',
          '  <file name="C.php" href="src/Sub/C.php.xml"><totals><lines total="1" executed="1"/></totals></file>',
          '</directory>',
        ].join('\n'),
      ),
    );
    expect(coveredSourceFiles(path.join(temp, 'coverage-xml'))).toEqual(['src/A.php', 'src/Sub/C.php']);
  });
});

describe('assembleCoverage (spec S9, criterion 6)', () => {
  it('copies exactly the two reports', () => {
    write(path.join(temp, 'source', 'coverage-xml', 'index.xml'), '<phpunit/>');
    write(path.join(temp, 'source', 'coverage-xml', 'src', 'A.php.xml'), '<phpunit/>');
    write(path.join(temp, 'source', 'junit.xml'), '<testsuites/>');
    const target = path.join(temp, 'assembled');
    write(path.join(target, 'stale.xml'), '<old/>');

    assembleCoverage({ coverageXml: path.join(temp, 'source', 'coverage-xml'), junit: path.join(temp, 'source', 'junit.xml') }, target);

    const files = readdirSync(target, { recursive: true, withFileTypes: true })
      .filter((entry) => entry.isFile())
      .map((entry) => path.relative(target, path.join(entry.parentPath, entry.name)).replace(/\\/g, '/'))
      .sort();
    expect(files).toEqual(['coverage-xml/index.xml', 'coverage-xml/src/A.php.xml', 'junit.xml']);
  });

  it("leaves eval()'d code and files without a report out of the copied index", () => {
    const source = path.join(temp, 'source', 'coverage-xml');
    write(
      path.join(source, 'index.xml'),
      INDEX(
        [
          '<file name="A.php" href="src/A.php.xml"><totals><lines total="4" executed="2"/></totals></file>',
          '<file name="A.php(64) : eval()\'d code" href="src/A.php(64) : eval()\'d code.xml"><totals><lines total="1" executed="1"/></totals></file>',
          '<file name="Gone.php" href="src/Gone.php.xml"><totals><lines total="1" executed="1"/></totals></file>',
          '<file name="Empty.php" href=""/>',
        ].join('\n'),
      ),
    );
    write(path.join(source, 'src', 'A.php.xml'), '<phpunit/>');
    write(path.join(temp, 'source', 'junit.xml'), '<testsuites/>');
    const target = path.join(temp, 'assembled');

    expect(coveredSourceFiles(source)).toEqual(['src/A.php', 'src/Gone.php']);
    assembleCoverage({ coverageXml: source, junit: path.join(temp, 'source', 'junit.xml') }, target);

    expect(coveredSourceFiles(path.join(target, 'coverage-xml'))).toEqual(['src/A.php']);
    const index = readFileSync(path.join(target, 'coverage-xml', 'index.xml'), 'utf8');
    expect(index).toContain('xmlns="https://schema.phpunit.de/coverage/1.0"');
    expect(index).not.toContain('Empty.php');
  });
});
