import * as path from 'node:path';
import { describe, expect, it } from 'vitest';
import { coverageArguments, coverageLevel, engineEnvironment, turbocovPathsProblem, enginePhpArguments, flagReports, isBenchTarget } from '../../src/coverage/arguments';
import { coverageSettings, type CoverageSettings } from '../../src/coverage/settings';

const P = path.join('/storage', 'runs', '1', 'p0');
const COBERTURA = `--coverage-cobertura=${path.join(P, 'cobertura.xml')}`;
const CLOVER = `--coverage-clover=${path.join(P, 'clover.xml')}`;
const XML = `--coverage-xml=${path.join(P, 'coverage-xml')}`;
const DEFAULTS = coverageSettings({ formats: undefined, level: undefined, engine: undefined, options: undefined, turbocovPaths: undefined });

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
    const all = [...args({ formats: ['clover', 'cobertura', 'coverage-xml'] }), ...enginePhpArguments(DEFAULTS, 'branch'), ...enginePhpArguments({ ...DEFAULTS, engine: 'pcov' }, 'branch')];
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
    expect(enginePhpArguments({ ...DEFAULTS, engine: 'pcov' }, undefined)).toEqual(['-dpcov.enabled=1']);
    expect(enginePhpArguments({ ...DEFAULTS, engine: 'xdebug' }, undefined)).toEqual([]);
    expect(enginePhpArguments({ ...DEFAULTS, engine: 'none' }, undefined)).toEqual([]);
  });

  it('sets XDEBUG_MODE=coverage over the inherited environment for xdebug only', () => {
    expect(engineEnvironment('xdebug', { PATH: '/bin', XDEBUG_MODE: 'debug' })).toEqual({ PATH: '/bin', XDEBUG_MODE: 'coverage' });
    expect(engineEnvironment('pcov', { PATH: '/bin' })).toBeUndefined();
    expect(engineEnvironment('none', { PATH: '/bin' })).toBeUndefined();
    expect(engineEnvironment('turbocov', { PATH: '/bin' })).toBeUndefined();
  });
});

// Spec S16, criteria 2 and 3: turbocov reads turbocov.collect_paths and turbocov.branches only at PHP startup.
describe('the engine turbocov', () => {
  const turbocov = (turbocovPaths: string[]): CoverageSettings => ({ ...DEFAULTS, engine: 'turbocov', turbocovPaths });

  it('passes the paths joined with a colon, and neither PCOV nor Xdebug', () => {
    expect(enginePhpArguments(turbocov(['src', 'lib/Core']), undefined)).toEqual(['-dturbocov.collect_paths=src:lib/Core']);
    expect(enginePhpArguments(turbocov(['/app/src']), 'line')).toEqual(['-dturbocov.collect_paths=/app/src']);
  });

  it('passes no collect_paths when the paths are empty, so php.ini keeps its own', () => {
    expect(enginePhpArguments(turbocov([]), undefined)).toEqual([]);
  });

  it('drops blank paths, and passes no collect_paths when none is left', () => {
    expect(enginePhpArguments(turbocov([' ', 'src', '']), undefined)).toEqual(['-dturbocov.collect_paths=src']);
    expect(enginePhpArguments(turbocov(['']), undefined)).toEqual([]);
    expect(enginePhpArguments(turbocov(['', '  ']), 'branch')).toEqual(['-dturbocov.branches=1']);
  });

  it('passes a lone @file as is (S16 criterion 2)', () => {
    expect(enginePhpArguments(turbocov(['@build/turbocov-paths.txt', ' ']), undefined)).toEqual(['-dturbocov.collect_paths=@build/turbocov-paths.txt']);
  });

  it('trims each kept entry before the @file check and the join (S16 criteria 2, 10)', () => {
    const message = 'Cannot collect coverage: testo.coverage.turbocovPaths mixes an @file entry with other entries; turbocov reads either paths or one @file.';
    expect(turbocovPathsProblem(turbocov(['  @paths.txt', 'src']))).toBe(message);
    expect(enginePhpArguments(turbocov([' @paths.txt ']), undefined)).toEqual(['-dturbocov.collect_paths=@paths.txt']);
    expect(enginePhpArguments(turbocov([' src ']), undefined)).toEqual(['-dturbocov.collect_paths=src']);
  });

  it('refuses an @file entry next to any other non-blank entry (S16 criterion 10)', () => {
    const message = 'Cannot collect coverage: testo.coverage.turbocovPaths mixes an @file entry with other entries; turbocov reads either paths or one @file.';
    expect(turbocovPathsProblem(turbocov(['@paths.txt', 'src']))).toBe(message);
    expect(turbocovPathsProblem(turbocov(['src', '@a.txt', '@b.txt']))).toBe(message);
    expect(turbocovPathsProblem(turbocov(['@a.txt', '@b.txt']))).toBe(message);
    expect(turbocovPathsProblem(turbocov(['@paths.txt', '']))).toBeUndefined();
    expect(turbocovPathsProblem(turbocov(['src', 'lib']))).toBeUndefined();
    expect(turbocovPathsProblem({ ...turbocov(['@paths.txt', 'src']), engine: 'pcov' })).toBeUndefined();
  });

  it('turns branches on at level branch or path only', () => {
    expect(enginePhpArguments(turbocov(['src']), 'branch')).toEqual(['-dturbocov.collect_paths=src', '-dturbocov.branches=1']);
    expect(enginePhpArguments(turbocov(['src']), 'path')).toEqual(['-dturbocov.collect_paths=src', '-dturbocov.branches=1']);
    expect(enginePhpArguments(turbocov([]), 'branch')).toEqual(['-dturbocov.branches=1']);
  });

  // S16 criterion 3, S6 criterion 3 (the person, ask #71): auto collects branches with turbocov under the same report
  // condition as Xdebug, and turbocov then gets its branch mode.
  it('sends auto as branch with Cobertura or Clover, and turns branches on', () => {
    expect(args({ ...turbocov(['src']), formats: ['cobertura'] })).toEqual([COBERTURA, '--coverage-level=branch', '--type=!bench']);
    expect(args({ ...turbocov(['src']), formats: ['clover'] })).toEqual([CLOVER, '--coverage-level=branch', '--type=!bench']);
    const settings = { ...turbocov(['src']), formats: ['clover'] as const };
    expect(enginePhpArguments(settings, coverageLevel({ settings, testoVersion: '0.10.41' }))).toEqual(['-dturbocov.collect_paths=src', '-dturbocov.branches=1']);
  });

  it('sends no auto level with coverage-xml alone, or before Testo 0.10.41', () => {
    const xml = { ...turbocov(['src']), formats: ['coverage-xml'] as const };
    expect(coverageLevel({ settings: xml, testoVersion: '0.10.41' })).toBeUndefined();
    expect(enginePhpArguments(xml, coverageLevel({ settings: xml, testoVersion: '0.10.41' }))).toEqual(['-dturbocov.collect_paths=src']);
    const cobertura = { ...turbocov(['src']), formats: ['cobertura'] as const };
    expect(coverageLevel({ settings: cobertura, testoVersion: '0.10.40' })).toBeUndefined();
    expect(enginePhpArguments(cobertura, coverageLevel({ settings: cobertura, testoVersion: '0.10.40' }))).toEqual(['-dturbocov.collect_paths=src']);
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
