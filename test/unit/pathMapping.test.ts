import { describe, expect, it } from 'vitest';
import { folderProblem, hostFileOf, PathMapper, readPathMappings } from '../../src/testo/pathMapping';

describe('readPathMappings', () => {
  it('reads entries with an absolute or a workspace-relative host', () => {
    const read = readPathMappings(
      [
        { host: '.', container: '/app' },
        { host: 'D:\\data\\shared', container: '/shared/' },
        { host: '/srv/lib', container: '/lib' },
      ],
      'D:\\git\\project',
    );
    expect(read.problems).toEqual([]);
    expect(read.mappings).toEqual([
      { host: 'd:/git/project', container: '/app' },
      { host: 'd:/data/shared', container: '/shared' },
      { host: '/srv/lib', container: '/lib' },
    ]);
  });

  it('resolves a relative host below the workspace folder', () => {
    expect(readPathMappings([{ host: 'api/', container: '/api' }], '/home/me/project').mappings).toEqual([
      { host: '/home/me/project/api', container: '/api' },
    ]);
  });

  it('ignores an entry with an empty host or a container that is not absolute, and names it', () => {
    const read = readPathMappings(
      [
        { host: '  ', container: '/app' },
        { host: '.', container: 'app' },
        { host: '.', container: '/ok' },
        'text',
        { host: '.', container: 7 },
      ],
      '/w',
    );
    expect(read.mappings).toEqual([{ host: '/w', container: '/ok' }]);
    expect(read.problems).toEqual([
      'testo.pathMappings: entry 1 is ignored: its host is empty.',
      'testo.pathMappings: entry 2 is ignored: its container does not start with /.',
      'testo.pathMappings: entry 4 is ignored: it is not an object with host and container strings.',
      'testo.pathMappings: entry 5 is ignored: it is not an object with host and container strings.',
    ]);
  });

  it('keeps the leading // of a UNC host', () => {
    expect(readPathMappings([{ host: '.', container: '/app' }], '\\\\server\\share\\ws').mappings).toEqual([
      { host: '//server/share/ws', container: '/app' },
    ]);
    expect(readPathMappings([{ host: '\\\\nas\\proj', container: '/app' }], 'd:/w').mappings).toEqual([{ host: '//nas/proj', container: '/app' }]);
  });

  it('spells a host under the workspace folder as the folder is spelt, on a Windows host', () => {
    // Test ids compare with case: a mapped result must match the discovered items, which take the folder's spelling.
    const read = readPathMappings(
      [
        { host: 'D:/Git/Proj', container: '/app' },
        { host: 'D:\\GIT\\proj\\Api', container: '/api' },
      ],
      'd:\\git\\proj',
      true,
    );
    expect(read.mappings).toEqual([
      { host: 'd:/git/proj', container: '/app' },
      { host: 'd:/git/proj/Api', container: '/api' },
    ]);
  });

  it('spells a host above the workspace folder as the folder is spelt, on a Windows host', () => {
    const read = readPathMappings([{ host: 'D:/Git', container: '/w' }, { host: 'D:/Other', container: '/o' }], 'd:\\git\\proj', true);
    expect(read.mappings).toEqual([
      { host: 'd:/git', container: '/w' },
      { host: 'd:/Other', container: '/o' },
    ]);
  });

  it('keeps the host as written on a case-sensitive host', () => {
    expect(readPathMappings([{ host: '/Home/me/p', container: '/app' }], '/home/me/p', false).mappings).toEqual([
      { host: '/Home/me/p', container: '/app' },
    ]);
  });

  it('reads anything but an array as no mappings', () => {
    expect(readPathMappings(undefined, '/w')).toEqual({ mappings: [], problems: [] });
    expect(readPathMappings({ host: '.', container: '/app' }, '/w')).toEqual({ mappings: [], problems: [] });
  });
});

describe('PathMapper', () => {
  const posix = new PathMapper(
    [
      { host: '/home/me/project', container: '/app' },
      { host: '/home/me/project/vendor-shared', container: '/opt/vendor' },
    ],
    false,
  );

  it('maps a host path to the container by the longest host prefix', () => {
    expect(posix.toContainer('/home/me/project/tests/ATest.php')).toBe('/app/tests/ATest.php');
    expect(posix.toContainer('/home/me/project/vendor-shared/bin/testo')).toBe('/opt/vendor/bin/testo');
    expect(posix.toContainer('/home/me/project')).toBe('/app');
  });

  it('maps a container path to the host by the longest container prefix', () => {
    expect(posix.toHost('/app/tests/ATest.php')).toBe('/home/me/project/tests/ATest.php');
    expect(posix.toHost('/opt/vendor/x.php')).toBe('/home/me/project/vendor-shared/x.php');
    expect(posix.toHost('/app')).toBe('/home/me/project');
  });

  it('matches a prefix only at a / boundary', () => {
    expect(posix.toHost('/app2/tests/ATest.php')).toBe('/app2/tests/ATest.php');
    expect(posix.toContainer('/home/me/project2/a.php')).toBe('/home/me/project2/a.php');
    expect(posix.isMapped('/home/me/project2/a.php')).toBe(false);
  });

  it('passes a path under no mapping unchanged', () => {
    expect(posix.toHost('/usr/lib/php/x.php')).toBe('/usr/lib/php/x.php');
    expect(posix.toContainer('/tmp/x.php')).toBe('/tmp/x.php');
    expect(posix.isMapped('/home/me/project/a.php')).toBe(true);
  });

  it('compares host paths without regard to case or slashes on a Windows host', () => {
    const windows = new PathMapper([{ host: 'd:/git/project', container: '/app' }], true);
    expect(windows.toContainer('D:\\Git\\Project\\tests\\ATest.php')).toBe('/app/tests/ATest.php');
    expect(windows.toHost('/app/tests/ATest.php')).toBe('d:/git/project/tests/ATest.php');
    expect(windows.isMapped('D:\\git\\other\\a.php')).toBe(false);
  });

  it('keeps container case as written', () => {
    const windows = new PathMapper([{ host: 'd:/git/project', container: '/app' }], true);
    expect(windows.toHost('/App/tests/ATest.php')).toBe('/App/tests/ATest.php');
  });

  it('maps everything under a container root of /', () => {
    const root = new PathMapper([{ host: '/srv/root', container: '/' }], false);
    expect(root.toHost('/etc/x.php')).toBe('/srv/root/etc/x.php');
    expect(root.toContainer('/srv/root/etc/x.php')).toBe('/etc/x.php');
    expect(root.toContainer('/srv/root')).toBe('/');
  });

  it('maps nothing without mappings', () => {
    const none = new PathMapper([], false);
    expect(none.active).toBe(false);
    expect(none.toHost('/app/a.php')).toBe('/app/a.php');
    expect(none.toContainer('/w/a.php')).toBe('/w/a.php');
  });
});

describe('folderProblem', () => {
  const mapper = new PathMapper([{ host: '/w', container: '/app' }], false);

  it('accepts a working directory and a script under the mappings', () => {
    expect(folderProblem({ mapper, prefixed: true, windowsHost: false, cwd: '/w', script: '/w/vendor/bin/testo' })).toBeUndefined();
  });

  it('names the working directory or the script that is under no mapping', () => {
    expect(folderProblem({ mapper, prefixed: true, windowsHost: false, cwd: '/x', script: '/w/vendor/bin/testo' })).toBe(
      '/x is not under any entry of testo.pathMappings.',
    );
    expect(folderProblem({ mapper, prefixed: false, windowsHost: false, cwd: '/w', script: '/opt/testo' })).toBe(
      '/opt/testo is not under any entry of testo.pathMappings.',
    );
  });

  it('asks for mappings when a prefix is set on a Windows host without them', () => {
    const none = new PathMapper([], true);
    expect(folderProblem({ mapper: none, prefixed: true, windowsHost: true, cwd: 'd:/w', script: 'd:/w/t' })).toBe(
      'Set testo.pathMappings: a Windows path cannot reach the container.',
    );
  });

  it('accepts no mappings on a POSIX host or without a prefix', () => {
    const none = new PathMapper([], false);
    expect(folderProblem({ mapper: none, prefixed: true, windowsHost: false, cwd: '/w', script: '/w/t' })).toBeUndefined();
    expect(folderProblem({ mapper: none, prefixed: false, windowsHost: true, cwd: 'd:/w', script: 'd:/w/t' })).toBeUndefined();
  });
});

describe('hostFileOf', () => {
  const api = new PathMapper([{ host: '/w/api', container: '/app' }], false);
  const web = new PathMapper([{ host: '/w/web', container: '/app' }], false);

  it('takes the first folder mapping that lands on an existing file', () => {
    const exists = (file: string): boolean => file === '/w/web/src/A.php';
    expect(hostFileOf('/app/src/A.php', [api, web], exists)).toBe('/w/web/src/A.php');
  });

  it('keeps the file as named when no mapping lands on an existing file', () => {
    expect(hostFileOf('/app/src/A.php', [api, web], () => false)).toBe('/app/src/A.php');
    expect(hostFileOf('/w/api/x.php', [], () => true)).toBe('/w/api/x.php');
  });
});
