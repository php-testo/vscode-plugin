import { describe, expect, it } from 'vitest';
import { applyProfile, diffProfiles, filterArguments, processEnvironment, processTypes, profileLabel, profileSettings, readProfiles, skippedTypeNotice, type TestoProfile } from '../../src/testo/profiles';

const ALL_KINDS = ['run', 'debug', 'coverage', 'mutation'];

describe('readProfiles (S11 criteria 1, 4, 5)', () => {
  it('reads a valid entry with every field, and fills the defaults of a bare one', () => {
    const { profiles, warnings } = readProfiles({
      user: undefined,
      workspace: [
        {
          name: 'Database',
          kinds: ['run', 'coverage'],
          types: ['test'],
          suites: ['Unit', 'My Suite'],
          groups: ['db', 'a b'],
          excludeGroups: ['slow'],
          settings: { php: '/usr/bin/php8.4', env: { APP_ENV: 'test' }, 'reports.html': false, 'coverage.engine': 'pcov' },
        },
        { name: 'Bare' },
      ],
    });

    expect(warnings).toEqual([]);
    expect(profiles).toEqual([
      {
        name: 'Database',
        source: 'workspace',
        kinds: ['run', 'coverage'],
        types: ['test'],
        suites: ['Unit', 'My Suite'],
        groups: ['db', 'a b'],
        excludeGroups: ['slow'],
        settings: { php: '/usr/bin/php8.4', env: { APP_ENV: 'test' }, 'reports.html': false, 'coverage.engine': 'pcov' },
      },
      { name: 'Bare', source: 'workspace', kinds: ALL_KINDS, types: [], suites: [], groups: [], excludeGroups: [], settings: {} },
    ]);
  });

  it('leaves out an entry without a name, with a name ending in « (Mutation)», or a built-in name', () => {
    const { profiles, warnings } = readProfiles({
      user: undefined,
      workspace: [{ kinds: ['run'] }, { name: '  ' }, { name: 'Fast (Mutation)' }, { name: 'Run' }, { name: 'Mutation' }, 'text', { name: 'Kept' }],
    });

    expect(profiles.map((profile) => profile.name)).toEqual(['Kept']);
    expect(warnings).toEqual([
      'testo.profiles: entry 1: it has no name.',
      'testo.profiles: entry 2: it has no name.',
      'testo.profiles: Fast (Mutation): a name must not end in « (Mutation)».',
      'testo.profiles: Run: a built-in profile has this name.',
      'testo.profiles: Mutation: a built-in profile has this name.',
      'testo.profiles: entry 6: it is not an object.',
    ]);
  });

  it('keeps the first of two entries with one name in a list', () => {
    const { profiles, warnings } = readProfiles({ user: undefined, workspace: [{ name: 'A', types: ['test'] }, { name: 'A' }] });

    expect(profiles).toHaveLength(1);
    expect(profiles[0]?.types).toEqual(['test']);
    expect(warnings).toEqual(['testo.profiles: A: an earlier entry has this name.']);
  });

  it('takes the user and the workspace list together; on a shared name the workspace entry wins', () => {
    const { profiles, warnings } = readProfiles({
      user: [{ name: 'Mine' }, { name: 'Shared', groups: ['user'] }],
      workspace: [{ name: 'Shared', groups: ['workspace'] }, { name: 'Team' }],
    });

    expect(profiles.map((profile) => [profile.name, profile.source, profile.groups])).toEqual([
      ['Mine', 'user', []],
      ['Shared', 'workspace', ['workspace']],
      ['Team', 'workspace', []],
    ]);
    expect(warnings).toEqual(['testo.profiles: Shared: an entry of the workspace list has this name.']);
  });

  it('reads no profiles from lists that are not set or not arrays', () => {
    expect(readProfiles({ user: undefined, workspace: undefined })).toEqual({ profiles: [], warnings: [] });
    expect(readProfiles({ user: { name: 'A' }, workspace: 'x' })).toEqual({ profiles: [], warnings: [] });
  });

  it('leaves out an unknown kind and a filter value of the wrong type, keeping the entry', () => {
    const { profiles, warnings } = readProfiles({
      user: undefined,
      workspace: [{ name: 'P', kinds: ['run', 'profile'], types: 'test', suites: ['Unit', 3], groups: null, excludeGroups: ['slow'] }],
    });

    expect(profiles).toEqual([
      { name: 'P', source: 'workspace', kinds: ['run'], types: [], suites: [], groups: [], excludeGroups: ['slow'], settings: {} },
    ]);
    expect(warnings).toEqual([
      'testo.profiles: P: unknown kind «profile».',
      'testo.profiles: P: types must be a list of strings.',
      'testo.profiles: P: suites must be a list of strings.',
      'testo.profiles: P: groups must be a list of strings.',
    ]);
  });

  it('takes kinds that are not a list as all four kinds, with a warning', () => {
    const { profiles, warnings } = readProfiles({ user: undefined, workspace: [{ name: 'P', kinds: 'run' }] });

    expect(profiles[0]?.kinds).toEqual(ALL_KINDS);
    expect(warnings).toEqual(['testo.profiles: P: kinds must be a list of run, debug, coverage, mutation.']);
  });

  it('keeps the run-time keys already built and leaves out other keys and values of the wrong type', () => {
    const { profiles, warnings } = readProfiles({
      user: undefined,
      workspace: [
        {
          name: 'P',
          settings: {
            executable: 'bin/testo',
            config: 'testo.php',
            cwd: 'app',
            runnerOptions: ['-q'],
            phpOptions: ['-dmemory_limit=1G'],
            commandPrefix: ['docker', 'compose', 'exec', 'app'],
            pathMappings: [{ host: '.', container: '/app' }],
            'coverage.formats': ['clover'],
            'coverage.level': 'branch',
            'coverage.options': [],
            'reports.junit': true,
            include: '**/*.php',
            'debug.port': 9003,
            'reports.openIn': 'browser',
            php: 8,
            env: { A: 1 },
            'coverage.engine': 'phpdbg',
            'coverage.formats_': [],
          },
        },
      ],
    });

    expect(profiles[0]?.settings).toEqual({
      executable: 'bin/testo',
      config: 'testo.php',
      cwd: 'app',
      runnerOptions: ['-q'],
      phpOptions: ['-dmemory_limit=1G'],
      commandPrefix: ['docker', 'compose', 'exec', 'app'],
      pathMappings: [{ host: '.', container: '/app' }],
      'coverage.formats': ['clover'],
      'coverage.level': 'branch',
      'coverage.options': [],
      'reports.junit': true,
    });
    expect(warnings).toEqual([
      'testo.profiles: P: settings.include is not a run-time setting.',
      'testo.profiles: P: settings.debug.port is not a run-time setting.',
      'testo.profiles: P: settings.reports.openIn is not a run-time setting.',
      'testo.profiles: P: settings.php has a value of the wrong type.',
      'testo.profiles: P: settings.env has a value of the wrong type.',
      'testo.profiles: P: settings.coverage.engine has a value of the wrong type.',
      'testo.profiles: P: settings.coverage.formats_ is not a run-time setting.',
    ]);
  });

  it('leaves out settings that are not an object', () => {
    const { profiles, warnings } = readProfiles({ user: undefined, workspace: [{ name: 'P', settings: ['php'] }] });

    expect(profiles[0]?.settings).toEqual({});
    expect(warnings).toEqual(['testo.profiles: P: settings must be an object.']);
  });
});

describe('profileLabel (S11 criterion 5)', () => {
  it('labels a profile with its name, and its mutation kind with « (Mutation)»', () => {
    expect(profileLabel('Database', 'run')).toBe('Database');
    expect(profileLabel('Database', 'coverage')).toBe('Database');
    expect(profileLabel('Database', 'mutation')).toBe('Database (Mutation)');
  });
});

function profile(name: string, extra: Partial<TestoProfile> = {}): TestoProfile {
  return { name, source: 'workspace', kinds: ALL_KINDS as TestoProfile['kinds'], types: [], suites: [], groups: [], excludeGroups: [], settings: {}, ...extra };
}

describe('diffProfiles (S11 criterion 6)', () => {
  const slots = (list: readonly { name: string; kind: string }[]): string[] => list.map((slot) => `${slot.name}/${slot.kind}`);

  it('creates every kind of a new entry and disposes every kind of a removed one', () => {
    const diff = diffProfiles([profile('Old', { kinds: ['run', 'debug'] })], [profile('New', { kinds: ['coverage'] })]);

    expect(slots(diff.remove)).toEqual(['Old/run', 'Old/debug']);
    expect(slots(diff.add)).toEqual(['New/coverage']);
    expect(diff.keep).toEqual([]);
  });

  it('treats a rename as a removal and a creation', () => {
    const diff = diffProfiles([profile('A', { kinds: ['run'] })], [profile('B', { kinds: ['run'] })]);

    expect(slots(diff.remove)).toEqual(['A/run']);
    expect(slots(diff.add)).toEqual(['B/run']);
  });

  it('disposes a removed kind, creates an added one, and keeps the rest with the new values', () => {
    const next = profile('P', { kinds: ['run', 'mutation'], groups: ['db'] });
    const diff = diffProfiles([profile('P', { kinds: ['run', 'debug'] })], [next]);

    expect(slots(diff.remove)).toEqual(['P/debug']);
    expect(slots(diff.add)).toEqual(['P/mutation']);
    expect(diff.keep).toEqual([{ name: 'P', kind: 'run', profile: next }]);
  });
});

describe('filterArguments (S11 criterion 8)', () => {
  it('gives --suite per suite, --group per group and --group !<g> per excluded group, a leading ! kept once', () => {
    // BL:command-run.txt «groups and excluded groups» and «suites and type».
    expect(filterArguments({ suites: ['Unit', 'My Suite'], groups: ['db', 'a b'], excludeGroups: ['slow', '!flaky'] })).toEqual([
      '--suite',
      'Unit',
      '--suite',
      'My Suite',
      '--group',
      'db',
      '--group',
      'a b',
      '--group',
      '!slow',
      '--group',
      '!flaky',
    ]);
    expect(filterArguments({ suites: [], groups: [], excludeGroups: [] })).toEqual([]);
  });
});

describe('processTypes (S11 criterion 9)', () => {
  it('gives a process without a type of its own every type of the profile', () => {
    expect(processTypes(['bench', '!test'], undefined)).toEqual(['bench', '!test']);
    expect(processTypes([], undefined)).toEqual([]);
  });

  it('keeps an own type the profile allows, and skips one it leaves out', () => {
    expect(processTypes([], 'bench')).toEqual(['bench']);
    expect(processTypes(['!bench'], 'test')).toEqual(['test']);
    expect(processTypes(['test'], 'test')).toEqual(['test']);
    expect(processTypes(['!bench'], 'bench')).toBeUndefined();
    expect(processTypes(['test'], 'bench')).toBeUndefined();
    expect(processTypes(['test', '!test'], 'test')).toBeUndefined();
  });

  it('words the skip notice', () => {
    expect(skippedTypeNotice('tests/CalcBench.php', 'Fast', 'bench')).toBe('Skipped tests/CalcBench.php: profile Fast leaves out type bench.');
  });
});

describe('profileSettings (S11 criterion 7, «Run-time keys»)', () => {
  const folder: Record<string, unknown> = { php: 'php', env: { A: 'folder', B: 'folder' }, runnerOptions: ['-q'] };
  const get = (key: string): unknown => folder[key];

  it('gives the profile value of a run-time key over the folder value, and the folder value for the rest', () => {
    const read = profileSettings(get, { php: '/opt/php', runnerOptions: [] });
    expect(read('php')).toBe('/opt/php');
    expect(read('runnerOptions')).toEqual([]);
    expect(read('include')).toBeUndefined();
  });

  it('merges env by variable name, the profile winning', () => {
    expect(profileSettings(get, { env: { B: 'profile', C: 'profile' } })('env')).toEqual({ A: 'folder', B: 'profile', C: 'profile' });
    expect(profileSettings(get, {})('env')).toEqual({ A: 'folder', B: 'folder' });
    expect(profileSettings(() => undefined, { env: { C: 'profile' } })('env')).toEqual({ C: 'profile' });
  });
});

describe('applyProfile (S11 criteria 8-10)', () => {
  const BASE = ['run', '-q', '-n', '--teamcity'];
  const bench = { path: '/p/tests/CalcBench.php', symbol: '\\CalcBench', member: 'sum', kind: 'bench' };
  const test = { path: '/p/tests/CalcTest.php', symbol: '\\CalcTest', member: 'adds', kind: 'test' };
  const processes = [
    { leading: BASE, selectors: ['--path', 'tests/A.php'] },
    { leading: BASE, types: ['bench'], selectors: ['--filter', 'CalcBench::sum'] },
    { leading: BASE, types: ['test'], selectors: ['--filter', 'CalcTest::adds'] },
  ];
  const targets = [[{ path: '/p/tests/A.php' }], [bench], [test]];

  it('leaves every process as it is without a profile, and with an empty filter (criterion 10)', () => {
    expect(applyProfile(processes, targets, undefined)).toEqual({ processes: processes.map((parts, index) => ({ parts, targets: targets[index] })), skipped: [] });
    expect(applyProfile(processes, targets, profile('Empty'))).toEqual(applyProfile(processes, targets, undefined));
  });

  it('adds the filter to every process, gives the profile types to one without its own, and skips one it leaves out', () => {
    const result = applyProfile(processes, targets, profile('Fast', { types: ['!bench'], suites: ['Unit'], groups: ['db'] }));

    expect(result.processes).toEqual([
      { parts: { ...processes[0], types: ['!bench'], filter: ['--suite', 'Unit', '--group', 'db'] }, targets: targets[0] },
      { parts: { ...processes[2], types: ['test'], filter: ['--suite', 'Unit', '--group', 'db'] }, targets: targets[2] },
    ]);
    expect(result.skipped).toEqual(['Skipped CalcBench::sum: profile Fast leaves out type bench.']);
  });
});

describe('processEnvironment (S11 criterion 3)', () => {
  const inherited = { PATH: '/bin', XDEBUG_CONFIG: 'idekey=x', XDEBUG_MODE: 'off' };

  it('inherits the environment with testo.env over it, and leaves it to the child when testo.env is empty', () => {
    expect(processEnvironment({ inherited, env: { APP_ENV: 'test', PATH: '/opt' }, debug: false, prefixed: false, namesIgnoreCase: false })).toEqual({
      PATH: '/opt',
      XDEBUG_CONFIG: 'idekey=x',
      XDEBUG_MODE: 'off',
      APP_ENV: 'test',
    });
    expect(processEnvironment({ inherited, env: {}, debug: false, prefixed: false, namesIgnoreCase: false })).toBeUndefined();
  });

  it('lets the coverage engine variables win over testo.env', () => {
    const coverage = (base: Readonly<Record<string, string | undefined>>) => ({ ...base, XDEBUG_MODE: 'coverage' });
    expect(processEnvironment({ inherited, env: { XDEBUG_MODE: 'debug' }, debug: false, prefixed: false, namesIgnoreCase: false, coverage })?.['XDEBUG_MODE']).toBe('coverage');
  });

  it('removes XDEBUG_CONFIG in a debug run even when testo.env sets it', () => {
    const environment = processEnvironment({ inherited, env: { XDEBUG_CONFIG: 'idekey=mine', A: '1' }, debug: true, prefixed: false, namesIgnoreCase: false });
    expect(environment).toEqual({ PATH: '/bin', A: '1', XDEBUG_MODE: 'debug' });
  });

  it('leaves the environment to the child under a prefix, where the variables go through env', () => {
    expect(processEnvironment({ inherited, env: { A: '1' }, debug: false, prefixed: true, namesIgnoreCase: false })).toBeUndefined();
  });
});
