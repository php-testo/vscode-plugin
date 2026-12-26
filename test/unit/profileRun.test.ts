import { describe, expect, it } from 'vitest';
import { engineEnvironment, enginePhpArguments, engineVariables } from '../../src/coverage/arguments';
import { coverageSettings } from '../../src/coverage/settings';
import { probeCommand } from '../../src/testo/containerCommand';
import { applyProfile, baseEnvironment, chosenPhp, filterArguments, mergeEnvironment, processLaunch, processTypes, profileSettings, skippedTypeNotice } from '../../src/testo/profileRun';
import type { TestoProfile } from '../../src/testo/profiles';

function profile(name: string, extra: Partial<TestoProfile> = {}): TestoProfile {
  return { name, source: 'workspace', kinds: ['run', 'debug', 'coverage', 'mutation'], types: [], suites: [], groups: [], excludeGroups: [], settings: {}, ...extra };
}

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
    const read = profileSettings(get, { php: '/opt/php', runnerOptions: [] }, false);
    expect(read('php')).toBe('/opt/php');
    expect(read('runnerOptions')).toEqual([]);
    expect(read('include')).toBeUndefined();
  });

  it('merges env by variable name, the profile winning', () => {
    expect(profileSettings(get, { env: { B: 'profile', C: 'profile' } }, false)('env')).toEqual({ A: 'folder', B: 'profile', C: 'profile' });
    expect(profileSettings(get, {}, false)('env')).toEqual({ A: 'folder', B: 'folder' });
    expect(profileSettings(() => undefined, { env: { C: 'profile' } }, false)('env')).toEqual({ C: 'profile' });
  });

  it('replaces the folder env with the profile env when the profile says so (spec S14, criterion 3)', () => {
    expect(profileSettings(get, { env: { C: 'profile' }, envReplaces: true }, false)('env')).toEqual({ C: 'profile' });
    expect(profileSettings(get, { env: {}, envReplaces: true }, false)('env')).toEqual({});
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

describe('mergeEnvironment (S11 criterion 3, review finding 4)', () => {
  it('replaces a variable of another case on Windows, and keeps both elsewhere', () => {
    expect(mergeEnvironment({ Path: 'C:/Windows', A: '1' }, { path: 'C:/x' }, true)).toEqual({ A: '1', path: 'C:/x' });
    expect(mergeEnvironment({ Path: '/bin' }, { path: '/x' }, false)).toEqual({ Path: '/bin', path: '/x' });
  });

  it("lets a profile's app_env win over the folder's APP_ENV on Windows", () => {
    const get = (key: string): unknown => (key === 'env' ? { APP_ENV: 'folder', B: 'folder' } : undefined);
    expect(profileSettings(get, { env: { app_env: 'profile' } }, true)('env')).toEqual({ B: 'folder', app_env: 'profile' });
  });
});

describe('chosenPhp (S11 criterion 7, review finding 1)', () => {
  it("takes the profile's php over testo.php, and leaves the lookup to an empty one", () => {
    expect(chosenPhp('/opt/php8.4', 'C:/php/php.exe')).toBe('/opt/php8.4');
    expect(chosenPhp(undefined, ' C:/php/php.exe ')).toBe('C:/php/php.exe');
    expect(chosenPhp('', undefined)).toBeUndefined();
  });
});

describe('a profile over the coverage settings (S11 criterion 7)', () => {
  it("runs the profile's engine over the folder's", () => {
    const folder = (key: string): unknown => ({ 'coverage.engine': 'xdebug', 'coverage.level': 'line' })[key];
    const get = profileSettings(folder, { 'coverage.engine': 'pcov' }, false);
    const settings = coverageSettings({ formats: get('coverage.formats'), level: get('coverage.level'), engine: get('coverage.engine'), options: get('coverage.options'), turbocovPaths: get('coverage.turbocovPaths') });
    expect(settings).toMatchObject({ engine: 'pcov', level: 'line' });
  });
});

describe('processLaunch (S11 criterion 3)', () => {
  const inherited = { PATH: '/bin', XDEBUG_CONFIG: 'idekey=x', XDEBUG_MODE: 'off' };
  const plain = { inherited, phpOptions: [], namesIgnoreCase: false, prefixed: false };

  it('inherits the environment with testo.env over it, and leaves it to the child when testo.env is empty', () => {
    expect(processLaunch({ ...plain, env: { APP_ENV: 'test', PATH: '/opt' } }).environment).toEqual({
      XDEBUG_CONFIG: 'idekey=x',
      XDEBUG_MODE: 'off',
      PATH: '/opt',
      APP_ENV: 'test',
    });
    expect(processLaunch({ ...plain, env: {} }).environment).toBeUndefined();
  });

  it('puts testo.phpOptions before -dpcov.enabled=1', () => {
    const coverage = { phpArguments: enginePhpArguments({ engine: 'pcov', turbocovPaths: [] }, undefined), variables: engineVariables('pcov') };
    expect(processLaunch({ ...plain, env: {}, phpOptions: ['-dextension=pcov'], coverage }).phpOptions).toEqual(['-dextension=pcov', '-dpcov.enabled=1']);
  });

  it('lets the Xdebug coverage mode win over testo.env, on the environment the run builds', () => {
    const env = { XDEBUG_MODE: 'debug', APP_ENV: 'test' };
    const base = baseEnvironment(inherited, env, false);
    const coverage = { phpArguments: [], variables: engineVariables('xdebug'), environment: engineEnvironment('xdebug', base) ?? {} };
    const launch = processLaunch({ ...plain, env, coverage });
    expect(launch.environment).toMatchObject({ XDEBUG_MODE: 'coverage', APP_ENV: 'test', PATH: '/bin' });
    expect(launch.variables).toEqual({ XDEBUG_MODE: 'coverage', APP_ENV: 'test' });
  });

  it('removes XDEBUG_CONFIG in a debug run even when testo.env sets it, after the debug options', () => {
    const launch = processLaunch({ ...plain, env: { XDEBUG_CONFIG: 'idekey=mine', A: '1' }, phpOptions: ['-dmemory_limit=1G'], debugOptions: ['-dxdebug.mode=debug'] });
    expect(launch.environment).toEqual({ PATH: '/bin', A: '1', XDEBUG_MODE: 'debug' });
    expect(launch.phpOptions).toEqual(['-dmemory_limit=1G', '-dxdebug.mode=debug']);
  });

  it('leaves the environment to the child under a prefix, where the variables go through env', () => {
    const launch = processLaunch({ ...plain, env: { A: '1' }, prefixed: true });
    expect(launch).toEqual({ phpOptions: [], variables: { A: '1' }, environment: undefined });
  });
});

describe('probeCommand with testo.phpOptions and testo.env (S11 criterion 3, review finding 2)', () => {
  it('passes the options to a local PHP', () => {
    expect(probeCommand([], 'php', '/app', ['-dextension=pcov'], { A: '1' })).toEqual({ file: 'php', leading: ['-dextension=pcov'] });
  });

  it('passes the variables through env and the options after PHP under a prefix', () => {
    expect(probeCommand(['docker', 'compose', 'exec', '-T', 'php'], 'php', '/app', ['-dzend_extension=xdebug'], { PHPRC: '/etc/php' })).toEqual({
      file: 'docker',
      leading: ['compose', 'exec', '-T', 'php', 'env', 'PHPRC=/etc/php', 'php', '-dzend_extension=xdebug'],
    });
  });
});
