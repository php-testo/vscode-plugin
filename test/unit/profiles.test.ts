import { describe, expect, it } from 'vitest';
import { configurationChoices, diffProfiles, profileLabel, recordedProfile, recordedRunValues, sameProfiles, readProfiles, runnableProfiles, type TestoProfile } from '../../src/testo/profiles';
import { enginePhpArguments } from '../../src/coverage/arguments';
import { coverageSettings } from '../../src/coverage/settings';
import { profileSettings } from '../../src/testo/profileRun';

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
            'coverage.turbocovPaths': ['src'],
            'reports.junit': true,
            include: '**/*.php',
            'debug.port': 9003,
            'reports.openIn': 'browser',
            php: 8,
            env: { A: 1 },
            'coverage.engine': 'phpdbg',
            'coverage.formats_': [],
            'infection.threads': 'max',
            'infection.scope': 'git-lines',
            'infection.options': ['--min-msi=80'],
            'infection.withUncovered': 'yes',
            'infection.scope_': 'all',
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
      'coverage.turbocovPaths': ['src'],
      'reports.junit': true,
      'infection.threads': 'max',
      'infection.scope': 'git-lines',
      'infection.options': ['--min-msi=80'],
    });
    expect(warnings).toEqual([
      'testo.profiles: P: settings.include is not a run-time setting.',
      'testo.profiles: P: settings.debug.port is not a run-time setting.',
      'testo.profiles: P: settings.reports.openIn is not a run-time setting.',
      'testo.profiles: P: settings.php has a value of the wrong type.',
      'testo.profiles: P: settings.env has a value of the wrong type.',
      'testo.profiles: P: settings.coverage.engine has a value of the wrong type.',
      'testo.profiles: P: settings.coverage.formats_ is not a run-time setting.',
      'testo.profiles: P: settings.infection.withUncovered has a value of the wrong type.',
      'testo.profiles: P: settings.infection.scope_ is not a run-time setting.',
    ]);
  });

  it('takes a threads value by the rule Infection settings use, trimmed (review 50849e4, 3)', () => {
    const { profiles, warnings } = readProfiles({ user: undefined, workspace: [{ name: 'P', settings: { 'infection.threads': '4 ' } }, { name: 'Q', settings: { 'infection.threads': 'auto' } }] });

    expect(profiles.map((profile) => profile.settings)).toEqual([{ 'infection.threads': '4 ' }, {}]);
    expect(warnings).toEqual(['testo.profiles: Q: settings.infection.threads has a value of the wrong type.']);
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

describe('runnableProfiles (S11 criterion 4, review finding 3)', () => {
  it('keeps the kinds this version runs and warns once for a profile left with none', () => {
    const read = runnableProfiles([profile('Mut', { kinds: ['mutation'] }), profile('All')], new Set(['run', 'debug', 'coverage']));
    expect(read.profiles.map((each) => each.kinds)).toEqual([[], ['run', 'debug', 'coverage']]);
    expect(read.warnings).toEqual(['testo.profiles: Mut: it has no kind this version runs; mutation comes with mutation testing.']);
  });
});

describe('sameProfiles (S11 criterion 19, review point 6)', () => {
  it('tells a saved change of an existing profile from the list in force', () => {
    const applied = [profile('Db', { groups: ['db'] })];
    expect(sameProfiles(applied, [profile('Db', { groups: ['db'] })])).toBe(true);
    expect(sameProfiles(applied, [profile('Db', { groups: ['db'], settings: { php: 'php8.4' } })])).toBe(false);
    expect(sameProfiles(applied, [profile('Db', { groups: ['db', 'slow'] })])).toBe(false);
    expect(sameProfiles(applied, [])).toBe(false);
  });
});

describe('recordedProfile (S11 criteria 23, 24)', () => {
  it('finds the named profile a run recorded, whatever its kinds now; none for a run without a name or a name gone', () => {
    const db = profile('Db', { kinds: ['run'], settings: { 'infection.threads': 'max' } });
    expect(recordedProfile('Db', [profile('Api'), db])).toBe(db);
    expect(recordedProfile('Gone', [db])).toBeUndefined();
    expect(recordedProfile(undefined, [db])).toBeUndefined();
  });
});

describe('recordedRunValues (S11 criterion 23; S14 criteria 5, 6, 12)', () => {
  const db = profile('Db', { settings: { 'infection.threads': 'max' } });
  const unit = profile('Unit', { settings: { 'infection.threads': '4' } });
  const presets: Readonly<Record<string, { profile: TestoProfile; refusal: (kind: string) => string | undefined }>> = {
    '/app\n.run/Unit.run.xml': { profile: unit, refusal: () => undefined },
    '/app\n.run/Docker.run.xml': { profile: unit, refusal: (kind) => (kind === 'mutation' ? 'no PHP for «PHP in Docker»' : undefined) },
  };
  const presetRun = (folder: string, relativePath: string) => presets[`${folder}\n${relativePath}`];

  it('gives the values of the named profile a run recorded, while it exists', () => {
    expect(recordedRunValues({ profileName: 'Db' }, '/app', [db], presetRun, 'mutation')).toEqual({ settings: db.settings });
    expect(recordedRunValues({ profileName: 'Gone' }, '/app', [db], presetRun, 'mutation')).toEqual({});
  });

  it('gives the values of the preset a run recorded for the folder, while its file is found', () => {
    expect(recordedRunValues({ presets: { '/app': '.run/Unit.run.xml' } }, '/app', [db], presetRun, 'mutation')).toEqual({ settings: unit.settings });
    expect(recordedRunValues({ presets: { '/app': '.run/Gone.run.xml' } }, '/app', [db], presetRun, 'mutation')).toEqual({});
    expect(recordedRunValues({ presets: { '/lib': '.run/Unit.run.xml' } }, '/app', [db], presetRun, 'mutation')).toEqual({});
    expect(recordedRunValues({}, '/app', [db], presetRun, 'mutation')).toEqual({});
  });

  it('says why the recorded preset cannot run the kind (criteria 5, 6)', () => {
    expect(recordedRunValues({ presets: { '/app': '.run/Docker.run.xml' } }, '/app', [], presetRun, 'mutation')).toEqual({ refusal: 'no PHP for «PHP in Docker»' });
  });

  // #646 a: a run of a preset's own profile records its label as profileName and its file in presets.
  it('takes the preset by its file before the profile by its label, so a relabelled preset is kept and refused', () => {
    const relabelled = { profileName: 'Unit (old label)', presets: { '/app': '.run/Unit.run.xml' } };
    expect(recordedRunValues(relabelled, '/app', [db], presetRun, 'mutation')).toEqual({ settings: unit.settings });
    const refused = { profileName: 'Docker', presets: { '/app': '.run/Docker.run.xml' } };
    expect(recordedRunValues(refused, '/app', [profile('Docker')], presetRun, 'mutation')).toEqual({ refusal: 'no PHP for «PHP in Docker»' });
  });

  it('falls back to the profile by its label when the recorded preset file is gone', () => {
    expect(recordedRunValues({ profileName: 'Db', presets: { '/app': '.run/Gone.run.xml' } }, '/app', [db], presetRun, 'mutation')).toEqual({ settings: db.settings });
  });
});

describe('configurationChoices (S12 criterion 13)', () => {
  it('offers one entry per named profile and kind, «<name> · Run|Debug|Coverage|Mutation», in the list order', () => {
    const choices = configurationChoices([profile('Database', { kinds: ['debug', 'run'] }), profile('Fast', { kinds: ['mutation'] })]);

    expect(choices).toEqual([
      { label: 'Database · Run', name: 'Database', kind: 'run' },
      { label: 'Database · Debug', name: 'Database', kind: 'debug' },
      { label: 'Fast · Mutation', name: 'Fast', kind: 'mutation' },
    ]);
  });

  it('offers nothing without a named profile', () => {
    expect(configurationChoices([])).toEqual([]);
  });
});

// Spec S16, criterion 1: turbocov is a coverage engine a named profile can choose.
describe('a profile with the engine turbocov', () => {
  it('is accepted and its engine and paths reach the PHP arguments of its run', () => {
    const { profiles, warnings } = readProfiles({
      user: undefined,
      workspace: [{ name: 'Turbo', settings: { 'coverage.engine': 'turbocov', 'coverage.turbocovPaths': [' src '] } }],
    });
    expect(warnings).toEqual([]);
    const folder = (key: string): unknown => ({ 'coverage.engine': 'xdebug', 'coverage.level': 'branch' })[key];
    const get = profileSettings(folder, profiles[0]?.settings ?? {}, false);
    const settings = coverageSettings({ formats: get('coverage.formats'), level: get('coverage.level'), engine: get('coverage.engine'), options: get('coverage.options'), turbocovPaths: get('coverage.turbocovPaths') });
    expect(settings.engine).toBe('turbocov');
    expect(enginePhpArguments(settings, settings.level)).toEqual(['-dturbocov.collect_paths=src', '-dturbocov.branches=1']);
  });
});
