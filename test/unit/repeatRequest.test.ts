import { describe, expect, it } from 'vitest';
import { NONE_LEFT, repeatProfile, repeatRequest } from '../../src/testo/repeatRequest';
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

describe('repeatProfile (S7 criterion 17)', () => {
  it('takes the recorded profile when it is registered, else Run', () => {
    expect(repeatProfile('coverage', new Set(['run', 'debug', 'coverage']))).toBe('coverage');
    expect(repeatProfile('mutation', new Set(['run', 'debug', 'coverage']))).toBe('run');
  });
});
