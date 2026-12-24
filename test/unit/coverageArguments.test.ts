import * as path from 'node:path';
import { describe, expect, it } from 'vitest';
import { coverageArguments, engineEnvironment, enginePhpArguments, flagReports, isBenchTarget } from '../../src/coverage/arguments';
import { coverageSettings, type CoverageSettings } from '../../src/coverage/settings';

const P = path.join('/storage', 'runs', '1', 'p0');
const COBERTURA = `--coverage-cobertura=${path.join(P, 'cobertura.xml')}`;
const CLOVER = `--coverage-clover=${path.join(P, 'clover.xml')}`;
const XML = `--coverage-xml=${path.join(P, 'coverage-xml')}`;
const DEFAULTS = coverageSettings({ formats: undefined, level: undefined, engine: undefined, options: undefined });

function args(settings: Partial<CoverageSettings>, version: string | null = '0.10.41', benchTarget = false): string[] {
  const testoVersion = version ?? undefined;
  return coverageArguments({ settings: { ...DEFAULTS, ...settings }, testoVersion, processFolder: P, benchTarget });
}

// The cases of testo-plugin testData/baseline/command-coverage.txt:1-14, with the extension's own report paths.
describe('coverageArguments, the IDEA baseline', () => {
  it('xdebug, default formats, auto level', () => {
    expect(args({})).toEqual([COBERTURA, XML, '--coverage-level=branch', '--type=!bench']);
  });

  it('xdebug, all formats', () => {
    expect(args({ formats: ['coverage-xml', 'cobertura', 'clover'] })).toEqual([CLOVER, COBERTURA, XML, '--coverage-level=branch', '--type=!bench']);
  });

  it('xdebug, only coverage-xml, auto level', () => {
    expect(args({ formats: ['coverage-xml'] })).toEqual([XML, '--type=!bench']);
  });

  it('xdebug, formats off', () => {
    expect(args({ formats: [] })).toEqual(['--coverage', '--type=!bench']);
  });

  it('xdebug, level line, own options', () => {
    expect(args({ level: 'line', options: ['--type=test', '--no-ansi'] })).toEqual([COBERTURA, XML, '--coverage-level=line', '--type=test', '--no-ansi']);
  });

  it('pcov, default formats, auto level', () => {
    expect(args({ engine: 'pcov' })).toEqual([COBERTURA, XML, '--type=!bench']);
  });

  it('pcov, level branch', () => {
    expect(args({ engine: 'pcov', level: 'branch' })).toEqual([COBERTURA, XML, '--coverage-level=branch', '--type=!bench']);
  });

  it('pcov, options empty', () => {
    expect(args({ engine: 'pcov', options: [] })).toEqual([COBERTURA, XML]);
  });
});

describe('coverageArguments', () => {
  it('sends auto as branch for xdebug with clover alone', () => {
    expect(args({ formats: ['clover'] })).toEqual([CLOVER, '--coverage-level=branch', '--type=!bench']);
  });

  it('sends no auto level for the engine none', () => {
    expect(args({ engine: 'none' })).toEqual([COBERTURA, XML, '--type=!bench']);
  });

  it('sends the level path as it is', () => {
    expect(args({ level: 'path', engine: 'none' })).toEqual([COBERTURA, XML, '--coverage-level=path', '--type=!bench']);
  });

  it('sends no level to Testo 0.10.40 or to an unknown Testo', () => {
    expect(args({ level: 'line' }, '0.10.40')).toEqual([COBERTURA, XML, '--type=!bench']);
    expect(args({}, '0.10.40')).toEqual([COBERTURA, XML, '--type=!bench']);
    expect(args({ level: 'branch' }, null)).toEqual([COBERTURA, XML, '--type=!bench']);
  });

  it('leaves --type=!bench out for a process that targets a bench item, and keeps the other options', () => {
    expect(args({ options: ['--type=!bench', '--no-ansi'] }, '0.10.41', true)).toEqual([COBERTURA, XML, '--coverage-level=branch', '--no-ansi']);
  });

  it('names reports in the folder of each process', () => {
    const other = path.join('/storage', 'runs', '1', 'p1');
    expect(coverageArguments({ settings: DEFAULTS, testoVersion: '0.10.41', processFolder: other, benchTarget: false })).toEqual([
      `--coverage-cobertura=${path.join(other, 'cobertura.xml')}`,
      `--coverage-xml=${path.join(other, 'coverage-xml')}`,
      '--coverage-level=branch',
      '--type=!bench',
    ]);
  });

  it('adds no Xdebug debug argument (criterion 6)', () => {
    const all = [...args({ formats: ['clover', 'cobertura', 'coverage-xml'] }), ...enginePhpArguments('xdebug'), ...enginePhpArguments('pcov')];
    expect(all.filter((each) => /xdebug\.mode=debug|XDEBUG_SESSION|start_with_request/.test(each))).toEqual([]);
  });
});

describe('flagReports', () => {
  it('lists the report each format flag writes, coverage-xml read through its index.xml', () => {
    expect(flagReports(['coverage-xml', 'clover', 'cobertura'], P)).toEqual([
      { format: 'clover', path: path.join(P, 'clover.xml') },
      { format: 'cobertura', path: path.join(P, 'cobertura.xml') },
      { format: 'coverage-xml', path: path.join(P, 'coverage-xml', 'index.xml') },
    ]);
    expect(flagReports([], P)).toEqual([]);
  });
});

describe('the engine', () => {
  it('enables PCOV before the Testo script and Xdebug through XDEBUG_MODE', () => {
    expect(enginePhpArguments('pcov')).toEqual(['-dpcov.enabled=1']);
    expect(enginePhpArguments('xdebug')).toEqual([]);
    expect(enginePhpArguments('none')).toEqual([]);
  });

  it('sets XDEBUG_MODE=coverage over the inherited environment for xdebug only', () => {
    expect(engineEnvironment('xdebug', { PATH: '/bin', XDEBUG_MODE: 'debug' })).toEqual({ PATH: '/bin', XDEBUG_MODE: 'coverage' });
    expect(engineEnvironment('pcov', { PATH: '/bin' })).toBeUndefined();
    expect(engineEnvironment('none', { PATH: '/bin' })).toBeUndefined();
  });
});

// S2 criteria 5, 9: a bench child has the kind bench; a method that is only a bench has no kind child.
describe('isBenchTarget', () => {
  const method = { path: '/p/tests/CalcTest.php', symbol: '\\App\\CalcTest', member: 'sumBench' };

  it('takes a @bench child and an :i:N@bench child', () => {
    expect(isBenchTarget({ ...method, kind: 'bench' }, undefined)).toBe(true);
    expect(isBenchTarget({ ...method, coordinates: 'i:0', kind: 'bench' }, undefined)).toBe(true);
  });

  it('takes a method or function whose only kind is bench', () => {
    expect(isBenchTarget(method, ['bench'])).toBe(true);
    expect(isBenchTarget({ path: '/p/f.php', symbol: '\\App\\benchSum' }, ['bench'])).toBe(true);
  });

  it('leaves out a method of several kinds, another kind, a class and a file', () => {
    expect(isBenchTarget(method, ['test', 'bench'])).toBe(false);
    expect(isBenchTarget({ ...method, kind: 'inline' }, undefined)).toBe(false);
    expect(isBenchTarget({ path: '/p/tests/CalcTest.php', symbol: '\\App\\CalcTest' }, undefined)).toBe(false);
    expect(isBenchTarget({ path: '/p/tests/CalcTest.php' }, undefined)).toBe(false);
  });
});
