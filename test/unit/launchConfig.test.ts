import { describe, expect, it } from 'vitest';
import { dynamicLaunches, emptyPathsNotice, innermostAt, launchError, lineAppliesTo, noTestsIn, profileProblem, readLaunch, splitLine } from '../../src/testo/launchConfig';

const base = { type: 'testo', request: 'launch', name: 'Testo' };

describe('readLaunch', () => {
  it('debugs every test by default, and runs them for «Run Without Debugging»', () => {
    expect(readLaunch(base)).toEqual({ ok: true, launch: { kind: 'debug', paths: [] } });
    expect(readLaunch({ ...base, noDebug: true })).toEqual({ ok: true, launch: { kind: 'run', paths: [] } });
  });

  it('keeps the kind, the profile and the paths it names', () => {
    expect(readLaunch({ ...base, kind: 'coverage', profile: 'Unit', paths: ['D:\\w\\tests', '/w/src/a.php'] })).toEqual({
      ok: true,
      launch: { kind: 'coverage', profile: 'Unit', paths: ['D:\\w\\tests', '/w/src/a.php'] },
    });
  });

  it('keeps a coverage kind under «Run Without Debugging», and runs a debug kind there instead of debugging', () => {
    expect(readLaunch({ ...base, kind: 'coverage', noDebug: true })).toEqual({ ok: true, launch: { kind: 'coverage', paths: [] } });
    expect(readLaunch({ ...base, kind: 'debug', noDebug: true })).toEqual({ ok: true, launch: { kind: 'run', paths: [] } });
    expect(readLaunch({ ...base, kind: 'run' })).toEqual({ ok: true, launch: { kind: 'run', paths: [] } });
  });

  it('refuses a field of the wrong shape, naming it', () => {
    expect(readLaunch({ ...base, kind: 'mutation' })).toEqual({ ok: false, reason: 'kind must be run, debug or coverage' });
    expect(readLaunch({ ...base, kind: 3 })).toEqual({ ok: false, reason: 'kind must be run, debug or coverage' });
    expect(readLaunch({ ...base, profile: '' })).toEqual({ ok: false, reason: 'profile must be the name of a testo.profiles entry' });
    expect(readLaunch({ ...base, profile: ['Unit'] })).toEqual({ ok: false, reason: 'profile must be the name of a testo.profiles entry' });
    expect(readLaunch({ ...base, paths: 'tests' })).toEqual({ ok: false, reason: 'paths must be a list of files and folders' });
    expect(readLaunch({ ...base, paths: ['tests', 1] })).toEqual({ ok: false, reason: 'paths must be a list of files and folders' });
    expect(readLaunch({ ...base, paths: ['tests', ' '] })).toEqual({ ok: false, reason: 'paths must be a list of files and folders' });
  });
});

describe('profileProblem', () => {
  const profiles = [
    { name: 'Unit', kinds: ['run', 'debug', 'coverage', 'mutation'] },
    { name: 'Slow', kinds: ['run'] },
  ];

  it('accepts a launch without a profile, or with a profile of its kind', () => {
    expect(profileProblem({ kind: 'debug', paths: [] }, profiles)).toBeUndefined();
    expect(profileProblem({ kind: 'coverage', profile: 'Unit', paths: [] }, profiles)).toBeUndefined();
    expect(profileProblem({ kind: 'run', profile: 'Slow', paths: [] }, profiles)).toBeUndefined();
  });

  it('names a profile that testo.profiles does not have, or that lacks the kind', () => {
    expect(profileProblem({ kind: 'run', profile: 'Gone', paths: [] }, profiles)).toBe('testo.profiles has no profile Gone');
    expect(profileProblem({ kind: 'debug', profile: 'Slow', paths: [] }, profiles)).toBe('profile Slow has no debug kind');
  });
});

describe('launchError', () => {
  it('names the launch configuration', () => {
    expect(launchError('Testo: Unit', 'profile Slow has no debug kind')).toBe(
      'Testo launch configuration «Testo: Unit»: profile Slow has no debug kind.',
    );
  });
});

describe('dynamicLaunches', () => {
  it('offers every test, the current file, the current test and each named profile in its first runnable kind', () => {
    expect(
      dynamicLaunches([
        { name: 'Unit', kinds: ['run', 'debug', 'coverage', 'mutation'] },
        { name: 'Slow', kinds: ['mutation', 'run'] },
        { name: 'Mutants', kinds: ['mutation'] },
      ]),
    ).toEqual([
      { ...base, name: 'Testo: all tests' },
      { ...base, name: 'Testo: current file', paths: ['${file}'] },
      { ...base, name: 'Testo: current test', paths: ['${file}:${lineNumber}'] },
      { ...base, name: 'Testo: Unit', profile: 'Unit' },
      { ...base, name: 'Testo: Slow', profile: 'Slow', kind: 'run' },
    ]);
  });
});

describe('noTestsIn', () => {
  it('names the paths that hold no Testo test', () => {
    expect(noTestsIn(['tests/Gone.php'])).toBe('no Testo tests in tests/Gone.php');
    expect(noTestsIn(['a', 'b'])).toBe('no Testo tests in a, b');
  });
});

describe('emptyPathsNotice', () => {
  it('says nothing when every place holds a test', () => {
    expect(emptyPathsNotice([{ place: 'tests', tests: 3 }])).toBeUndefined();
  });

  it('warns about the places without tests while others run', () => {
    expect(emptyPathsNotice([{ place: 'tests', tests: 3 }, { place: 'gone', tests: 0 }])).toEqual({ level: 'warning', reason: 'no Testo tests in gone' });
  });

  it('refuses when no place holds a test, also a whole folder without paths', () => {
    expect(emptyPathsNotice([{ place: 'a', tests: 0 }, { place: 'b', tests: 0 }])).toEqual({ level: 'error', reason: 'no Testo tests in a, b' });
    expect(emptyPathsNotice([{ place: 'api', tests: 0 }])).toEqual({ level: 'error', reason: 'no Testo tests in api' });
  });
});

describe('splitLine', () => {
  it('takes a line number off the end of a path, as a zero-based row', () => {
    expect(splitLine('tests/CalculatorTest.php:14')).toEqual({ path: 'tests/CalculatorTest.php', row: 13 });
    expect(splitLine('C:\\app\\tests\\CalculatorTest.php:1')).toEqual({ path: 'C:\\app\\tests\\CalculatorTest.php', row: 0 });
  });

  it('leaves a path without a line number whole, a drive letter included', () => {
    expect(splitLine('tests')).toEqual({ path: 'tests' });
    expect(splitLine('C:\\app\\tests')).toEqual({ path: 'C:\\app\\tests' });
    expect(splitLine('tests/CalculatorTest.php:0')).toEqual({ path: 'tests/CalculatorTest.php:0' });
    expect(splitLine(':12')).toEqual({ path: ':12' });
  });
});

describe('innermostAt', () => {
  interface Node {
    readonly id: string;
    readonly lines?: { readonly start: number; readonly end: number };
    readonly children: readonly Node[];
  }
  const at = (nodes: readonly Node[], row: number): string | undefined =>
    innermostAt(nodes, row, (node) => node.lines, (node) => node.children)?.id;
  const dataSet = { id: 'adds#0', lines: { start: 12, end: 16 }, children: [] };
  const adds = { id: 'adds', lines: { start: 12, end: 16 }, children: [dataSet] };
  const fails = { id: 'failsOnPurpose', lines: { start: 18, end: 22 }, children: [] };
  const calculator = { id: 'CalculatorTest', lines: { start: 10, end: 30 }, children: [adds, fails] };
  const fn = { id: 'standalone', lines: { start: 33, end: 36 }, children: [] };
  const unplaced = { id: 'unplaced', children: [] };

  it('finds the test method or function that holds the row', () => {
    expect(at([calculator, fn], 15)).toBe('adds');
    expect(at([calculator, fn], 18)).toBe('failsOnPurpose');
    expect(at([calculator, fn], 36)).toBe('standalone');
  });

  it('falls back to the class between its methods, and to nothing outside every test', () => {
    expect(at([calculator, fn], 17)).toBe('CalculatorTest');
    expect(at([calculator, fn], 3)).toBeUndefined();
    expect(at([unplaced], 3)).toBeUndefined();
  });

  it('keeps the test whose child only shares its lines, so every data set runs', () => {
    expect(at([calculator], 14)).toBe('adds');
  });
});

describe('lineAppliesTo', () => {
  it('takes a line for the one file the path names', () => {
    expect(lineAppliesTo('/app/tests/CalculatorTest.php', ['/app/tests/CalculatorTest.php'])).toBe(true);
  });

  it('refuses a line on a folder, or on a path that names no test file', () => {
    expect(lineAppliesTo('/app/tests', ['/app/tests/CalculatorTest.php'])).toBe(false);
    expect(lineAppliesTo('/app/tests', ['/app/tests/A.php', '/app/tests/B.php'])).toBe(false);
    expect(lineAppliesTo('/app/tests/Gone.php', [])).toBe(false);
  });
});
