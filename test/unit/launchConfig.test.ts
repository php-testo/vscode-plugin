import { describe, expect, it } from 'vitest';
import { dynamicLaunches, emptyPathsNotice, launchError, noTestsIn, profileProblem, readLaunch } from '../../src/testo/launchConfig';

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
  it('offers every test, the current file and each named profile in its first runnable kind', () => {
    expect(
      dynamicLaunches([
        { name: 'Unit', kinds: ['run', 'debug', 'coverage', 'mutation'] },
        { name: 'Slow', kinds: ['mutation', 'run'] },
        { name: 'Mutants', kinds: ['mutation'] },
      ]),
    ).toEqual([
      { ...base, name: 'Testo: all tests' },
      { ...base, name: 'Testo: current file', paths: ['${file}'] },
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
