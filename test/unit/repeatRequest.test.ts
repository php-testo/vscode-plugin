import { describe, expect, it } from 'vitest';
import * as repeatModule from '../../src/testo/repeatRequest';
import { NONE_LEFT, repeatChoice, repeatNotice, repeatPreset, repeatProfile, repeatRequest, repeatTarget, scopeRepeatKind, scopeRequest } from '../../src/testo/repeatRequest';
import { locationKey } from '../../src/testo/runArchive';

const API = { name: 'api', path: 'D:\\work\\api' };
const WEB = { name: 'web', path: '/srv/web' };

/** Test ids that exist now, each standing for its item. */
const items = (...ids: string[]) => {
  const known = new Set(ids);
  return (id: string): string | undefined => (known.has(id) ? id : undefined);
};

describe('repeatRequest (S7 criterion 17)', () => {
  it('runs every test again for a run of all tests', () => {
    expect(repeatRequest('all', [API], items())).toEqual({ kind: 'all', exclude: [], missing: [] });
  });

  it('resolves each key in the workspace folder of its name', () => {
    const login = { path: 'd:/work/api/tests/UserTest.php', symbol: '\\Tests\\UserTest', member: 'testLogin' };
    const key = locationKey('api', API.path, login);

    expect(repeatRequest({ include: [key], exclude: [] }, [WEB, API], items('d:/work/api/tests/UserTest.php::\\Tests\\UserTest::testLogin'))).toEqual({
      kind: 'some',
      include: ['d:/work/api/tests/UserTest.php::\\Tests\\UserTest::testLogin'],
      exclude: [],
      missing: [],
    });
  });

  it('resolves a key of a folder that is not open in the only folder', () => {
    expect(repeatRequest({ include: ['other/tests/A.php::\\A'], exclude: [] }, [WEB], items('/srv/web/tests/A.php::\\A'))).toMatchObject({
      kind: 'some',
      include: ['/srv/web/tests/A.php::\\A'],
    });
  });

  it('leaves out a key whose folder is not open when there are several folders', () => {
    expect(repeatRequest({ include: ['other/tests/A.php::\\A', 'web/B.php'], exclude: [] }, [WEB, API], items('/srv/web/B.php'))).toEqual({
      kind: 'some',
      include: ['/srv/web/B.php'],
      exclude: [],
      missing: ['other/tests/A.php::\\A'],
    });
  });

  it('names the tests that no longer exist, and says when none is left', () => {
    const result = repeatRequest({ include: ['web/gone.php::\\Gone'], exclude: [] }, [WEB], items());

    expect(result).toEqual({ kind: 'none', missing: ['web/gone.php::\\Gone'] });
    expect(NONE_LEFT).toBe("None of this run's tests exist any more.");
  });

  it('reads an empty include with an exclude as every test but the excluded ones', () => {
    expect(repeatRequest({ include: [], exclude: ['web/B.php', 'web/C.php'] }, [WEB], items('/srv/web/B.php'))).toEqual({
      kind: 'all',
      exclude: ['/srv/web/B.php'],
      missing: [],
    });
  });
});

describe('repeatNotice (S7 criterion 17)', () => {
  it('names the tests left out in one warning', () => {
    expect(repeatNotice({ kind: 'some', include: ['b'], exclude: [], missing: ['web/A.php::\\A', 'web/C.php'] })).toEqual({
      severity: 'warning',
      text: 'These tests of the run no longer exist: web/A.php::\\A, web/C.php',
    });
  });

  it('says only that none is left when no test is left', () => {
    const expected = { severity: 'info', text: "None of this run's tests exist any more." };
    expect(repeatNotice({ kind: 'none', missing: ['web/gone.php::\\Gone'] })).toEqual(expected);
    expect(repeatNotice({ kind: 'none', missing: [] })).toEqual(expected);
  });

  it('names the workspace folder of a scope that is not open', () => {
    expect(repeatNotice({ kind: 'none', missing: [], closedFolder: 'api' })).toEqual({
      severity: 'info',
      text: 'The workspace folder api of this run is not open.',
    });
  });

  it('says nothing when every test is there', () => {
    expect(repeatNotice({ kind: 'all', exclude: [], missing: [] })).toBeUndefined();
  });
});

describe('repeatProfile (S7 criterion 17)', () => {
  it('takes the recorded profile when it is registered, else Run', () => {
    expect(repeatProfile('coverage', new Set(['run', 'debug', 'coverage']))).toBe('coverage');
    expect(repeatProfile('mutation', new Set(['run', 'debug', 'coverage']))).toBe('run');
  });

  it('repeats a mutation run with the Mutation profile when it is registered (S9 criterion 28)', () => {
    expect(repeatProfile('mutation', new Set(['run', 'debug', 'coverage', 'mutation']))).toBe('mutation');
  });
});

describe('repeatTarget (S11 criterion 24)', () => {
  const builtIns = new Set(['run', 'debug', 'coverage', 'mutation'] as const);
  const named = (...known: string[]) => (name: string, kind: string): boolean => known.includes(`${name}/${kind}`);

  it('takes the named profile the run recorded, of the same kind', () => {
    expect(repeatTarget({ profile: 'mutation', profileName: 'Db' }, builtIns, named('Db/mutation'))).toEqual({ named: 'Db', kind: 'mutation' });
  });

  it('takes the built-in profile of the same kind when the name is gone, or has lost that kind', () => {
    expect(repeatTarget({ profile: 'coverage', profileName: 'Gone' }, builtIns, named('Db/coverage'))).toEqual({ builtIn: 'coverage' });
    expect(repeatTarget({ profile: 'coverage', profileName: 'Db' }, builtIns, named('Db/run'))).toEqual({ builtIn: 'coverage' });
  });

  it('takes the recorded built-in profile when the run used none', () => {
    expect(repeatTarget({ profile: 'debug' }, builtIns, named('Db/debug'))).toEqual({ builtIn: 'debug' });
  });

  describe('in another kind (S13 criterion 8)', () => {
    it('takes the named profile of the recorded name in that kind', () => {
      expect(repeatTarget({ profile: 'run', profileName: 'Db' }, builtIns, named('Db/run', 'Db/debug'), 'debug')).toEqual({ named: 'Db', kind: 'debug' });
    });

    it('takes the built-in profile of that kind when the name has no profile of it, or the run used none', () => {
      expect(repeatTarget({ profile: 'run', profileName: 'Db' }, builtIns, named('Db/run'), 'coverage')).toEqual({ builtIn: 'coverage' });
      expect(repeatTarget({ profile: 'coverage' }, builtIns, named('Db/mutation'), 'mutation')).toEqual({ builtIn: 'mutation' });
    });
  });
});

describe('repeatPreset (S14 criteria 12, 12a)', () => {
  const presets = { '/app': '.run/Unit.run.xml' };

  it('repeats a built-in run with the presets it recorded, in its kind or another one (S13 criterion 8)', () => {
    expect(repeatPreset({ profile: 'coverage', presets })).toEqual({ presets, kind: 'coverage' });
    expect(repeatPreset({ profile: 'run', presets }, 'mutation')).toEqual({ presets, kind: 'mutation' });
  });

  it('leaves a run that recorded no preset to repeatTarget', () => {
    expect(repeatPreset({ profile: 'run' })).toBeUndefined();
    expect(repeatPreset({ profile: 'run', presets: {} })).toBeUndefined();
  });
});

// #646 a: a run of a preset's own profile records its label as profileName and its file in presets.
describe('repeatChoice (S11 criterion 24; S14 criteria 12, 12a)', () => {
  const presets = { '/app': '.run/Unit.run.xml' };
  const registered = new Set(['run', 'coverage'] as const);
  const has = (...names: string[]) => (name: string) => names.includes(name);

  it('repeats with the named profile while it exists, also when the run recorded a preset file', () => {
    expect(repeatChoice({ profile: 'run', profileName: 'Unit', presets }, registered, has('Unit'))).toEqual({ named: 'Unit', kind: 'run' });
  });

  it('repeats with the recorded preset once its label is gone, and a built-in run with its presets', () => {
    expect(repeatChoice({ profile: 'run', profileName: 'Old label', presets }, registered, has())).toEqual({ presets, kind: 'run' });
    expect(repeatChoice({ profile: 'coverage', presets }, registered, has(), 'run')).toEqual({ presets, kind: 'run' });
  });

  it('repeats with a built-in profile otherwise', () => {
    expect(repeatChoice({ profile: 'coverage' }, registered, has())).toEqual({ builtIn: 'coverage' });
    expect(repeatChoice({ profile: 'run', profileName: 'Gone' }, registered, has())).toEqual({ builtIn: 'run' });
  });
});

describe('a CodeLens scope (S7 criteria 2, 17, amended 0.6)', () => {
  it('records the scope with its config file relative to the folder, and labels it', () => {
    expect(scopeRequest({ kind: 'suite', config: 'D:\\work\\api\\testo.php', suite: 'Unit' }, API)).toEqual({
      scope: { kind: 'suite', config: 'testo.php', suite: 'Unit' },
      folder: 'api',
    });
    expect(scopeRequest({ kind: 'group', groups: ['db', 'slow'] }, API)).toEqual({ scope: { kind: 'group', groups: ['db', 'slow'] }, folder: 'api' });
  });

  it('records and repeats a run with arguments as written (spec S8, criterion 16)', () => {
    const scope = { kind: 'arguments', arguments: ['--config', 'D:\\work\\api\\testo.php'] } as const;

    expect(scopeRequest(scope, API)).toEqual({ scope, folder: 'api' });
    expect(repeatRequest({ scope, folder: 'api' }, [WEB, API], items())).toEqual({ kind: 'scope', folder: API, scope, missing: [] });
  });

  it('repeats the same scope in the folder of its name, else the only folder', () => {
    const recorded = { scope: { kind: 'config', config: 'conf/testo.php' }, folder: 'api' } as const;

    expect(repeatRequest(recorded, [WEB, API], items())).toEqual({
      kind: 'scope',
      folder: API,
      scope: { kind: 'config', config: 'd:/work/api/conf/testo.php' },
      missing: [],
    });
    expect(repeatRequest(recorded, [WEB], items())).toMatchObject({ kind: 'scope', folder: WEB, scope: { config: '/srv/web/conf/testo.php' } });
    expect(repeatRequest(recorded, [WEB, { name: 'x', path: '/x' }], items())).toEqual({ kind: 'none', missing: [], closedFolder: 'api' });
  });
});

// Spec S21, criteria 1, 2, 6 (#775): a CodeLens scope reruns in every kind, as a run of tests does.
describe('scopeRepeatKind: the kind a CodeLens scope reruns in (spec S21, criteria 1, 2, 6)', () => {
  const ALL = new Set(['run', 'debug', 'coverage', 'mutation'] as const);

  it('reruns in the kind picked', () => {
    for (const kind of ['run', 'debug', 'coverage', 'mutation'] as const) {
      expect(scopeRepeatKind({ profile: 'run' }, ALL, kind)).toBe(kind);
    }
  });

  it('repeats the recorded kind when none is picked', () => {
    expect(scopeRepeatKind({ profile: 'coverage' }, ALL, undefined)).toBe('coverage');
  });

  it('falls back to Run when the kind has no profile', () => {
    expect(scopeRepeatKind({ profile: 'mutation' }, new Set(['run', 'debug', 'coverage'] as const), undefined)).toBe('run');
  });

  it('no longer tells that a scope repeats only as a Run', () => {
    expect(Object.keys(repeatModule)).not.toContain('SCOPE_RUN_ONLY');
    expect(Object.keys(repeatModule)).not.toContain('repeatsIn');
  });
});
