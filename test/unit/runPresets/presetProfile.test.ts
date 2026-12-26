import { describe, expect, it } from 'vitest';
import { profileSettings } from '../../../src/testo/profileRun';
import { readConfiguration } from '../../../src/testo/runPresets/configuration';
import { presetLabels, presetProfile, presetRunRefusal, readInterpreters, type FoundPreset } from '../../../src/testo/runPresets/presetProfile';
import { DEFAULT_PRESET_VALUES, type PresetValues } from '../../../src/testo/runPresets/values';
import { parseXml } from '../../../src/testo/runPresets/xmlTree';
import { configurationOf } from './baselines';

const CONTEXT = { folder: '/project', home: '/home/me' };

function preset(values: PresetValues, name = 'Unit', relativePath = '.run/Unit.run.xml'): FoundPreset {
  return { name, label: name, relativePath, folder: '/project', values };
}

describe('presetProfile (S14 criteria 3, 5, 7)', () => {
  it('gives every field of BL:persistence.txt «every field» as the run-time key of the appendix table', () => {
    const values = readConfiguration(parseXml(configurationOf('persistence.txt', 'every field')), CONTEXT);

    const profile = presetProfile(preset(values), { 'PHP 8.4 (Docker)': '/usr/bin/php8.4' });

    expect(profile.settings).toEqual({
      php: '/usr/bin/php8.4',
      phpOptions: ['-d', 'memory_limit=1G'],
      cwd: '/work/app',
      env: { APP_ENV: 'test', XDEBUG_MODE: 'off' },
      envReplaces: true,
      config: '/work/app/testo.php',
      runnerOptions: ['-q', '--stop-on-failure'],
      executable: '/opt/testo/bin/testo',
      'coverage.engine': 'pcov',
      'coverage.formats': ['clover'],
      'coverage.level': 'path',
      'coverage.options': ['--type=test'],
      'reports.html': false,
      'reports.junit': true,
      'infection.scope': 'git-lines',
      'infection.gitDiffBase': 'main',
      'infection.threads': '4',
      'infection.onlyCoveringTestCases': true,
      'infection.withUncovered': true,
      'infection.timeoutsAsEscaped': true,
      'infection.mutators': '@default',
      'infection.staticAnalysisTool': 'phpstan',
      'infection.options': ['--debug'],
    });
    expect(profile).toMatchObject({ types: ['bench'], kinds: ['run', 'debug', 'coverage', 'mutation'] });
  });

  it('gives IDEA defaults, not the folder values, for a preset with nothing saved (Q2)', () => {
    const profile = presetProfile(preset(DEFAULT_PRESET_VALUES), {});

    expect(profile.settings).toMatchObject({
      config: '',
      cwd: '',
      runnerOptions: ['-q', '-n', '--teamcity'],
      executable: 'vendor/bin/testo',
      'coverage.engine': 'xdebug',
      'coverage.formats': ['cobertura', 'coverage-xml'],
      'coverage.options': ['--type=!bench'],
    });
  });

  it('runs with the environment variables of the preset alone, none of the folder (criterion 3, Q2)', () => {
    const folder = (key: string): unknown => (key === 'env' ? { APP_ENV: 'local' } : undefined);
    const env = (values: PresetValues): unknown => profileSettings(folder, presetProfile(preset(values), {}).settings, false)('env');

    expect(env(DEFAULT_PRESET_VALUES)).toEqual({});
    expect(env({ ...DEFAULT_PRESET_VALUES, env: { XDEBUG_MODE: 'off' } })).toEqual({ XDEBUG_MODE: 'off' });
  });

  it('leaves the PHP to the folder for a preset without an interpreter name (criterion 5)', () => {
    expect(presetProfile(preset(DEFAULT_PRESET_VALUES), { 'PHP 8.4': '/usr/bin/php' }).settings).not.toHaveProperty('php');
  });

  it('leaves the coverage engine to the folder for an engine the extension does not run (criterion 6)', () => {
    const profile = presetProfile(preset({ ...DEFAULT_PRESET_VALUES, coverageEngine: { unsupported: 'PHPDBG' } }), {});

    expect(profile.settings).not.toHaveProperty('coverage.engine');
  });

  it('names the profile by the preset label and keeps the filter', () => {
    const values = { ...DEFAULT_PRESET_VALUES, suites: ['Unit'], groups: ['db', 'a,b'], excludeGroups: ['slow'] };

    expect(presetProfile({ ...preset(values), label: 'Unit (app)' }, {})).toMatchObject({
      name: 'Unit (app)',
      suites: ['Unit'],
      groups: ['db', 'a,b'],
      excludeGroups: ['slow'],
    });
  });
});

describe('presetRunRefusal (S14 criteria 5, 6)', () => {
  it('stops a run with an interpreter name that has no path', () => {
    const named = preset({ ...DEFAULT_PRESET_VALUES, interpreterName: 'PHP 8.4' }, 'Unit');

    expect(presetRunRefusal(named, 'run', {})).toBe('Testo: preset «Unit» uses the PHP interpreter «PHP 8.4»; pick its path in the Settings view.');
  });

  it('lets a run with a mapped interpreter name or without a name start', () => {
    const named = preset({ ...DEFAULT_PRESET_VALUES, interpreterName: 'PHP 8.4' });

    expect(presetRunRefusal(named, 'run', { 'PHP 8.4': '/usr/bin/php' })).toBeUndefined();
    expect(presetRunRefusal(preset(DEFAULT_PRESET_VALUES), 'debug', {})).toBeUndefined();
  });

  it('stops coverage and mutation runs of an unsupported engine, and not Run or Debug', () => {
    const phpdbg = preset({ ...DEFAULT_PRESET_VALUES, coverageEngine: { unsupported: 'PHPDBG' } }, 'Cov');
    const message = 'Testo: the coverage engine PHPDBG of preset «Cov» is not supported; choose Xdebug, PCOV or Turbocov.';

    expect(presetRunRefusal(phpdbg, 'coverage', {})).toBe(message);
    expect(presetRunRefusal(phpdbg, 'mutation', {})).toBe(message);
    expect(presetRunRefusal(phpdbg, 'run', {})).toBeUndefined();
    expect(presetRunRefusal(phpdbg, 'debug', {})).toBeUndefined();
  });

  it('lets coverage and mutation runs of a Turbocov preset start (S16 criterion 8)', () => {
    const turbocov = preset({ ...DEFAULT_PRESET_VALUES, coverageEngine: 'turbocov' }, 'Fast');

    expect(presetRunRefusal(turbocov, 'coverage', {})).toBeUndefined();
    expect(presetRunRefusal(turbocov, 'mutation', {})).toBeUndefined();
  });
});

describe('readInterpreters (testo.phpInterpreters)', () => {
  it('keeps the names with a non-empty string path and drops the rest', () => {
    expect(readInterpreters({ 'PHP 8.4': ' /usr/bin/php ', Empty: '', Wrong: 3 })).toEqual({ 'PHP 8.4': '/usr/bin/php' });
    expect(readInterpreters('php')).toEqual({});
    expect(readInterpreters(undefined)).toEqual({});
  });
});

describe('presetLabels (S14 criterion 7)', () => {
  const found = (name: string, folder: string, relativePath: string) => ({ name, folder, folderName: folder.slice(1), relativePath });

  it('labels a preset by its name in a single-root workspace', () => {
    expect(presetLabels([found('Unit', '/app', '.run/Unit.run.xml')], [], false)).toEqual(['Unit']);
  });

  it('adds the folder name in a multi-root workspace', () => {
    expect(presetLabels([found('Unit', '/app', '.run/Unit.run.xml')], [], true)).toEqual(['Unit (app)']);
  });

  it('adds the relative path to a label a testo.profiles entry or a built-in profile already has', () => {
    const presets = [found('Smoke', '/app', '.run/Smoke.run.xml'), found('Run', '/app', '.run/Run.run.xml')];

    expect(presetLabels(presets, ['Smoke'], false)).toEqual(['Smoke (.run/Smoke.run.xml)', 'Run (.run/Run.run.xml)']);
  });

  it('adds the relative path to every preset of a label two presets share', () => {
    const presets = [found('Unit', '/app', '.run/Unit.run.xml'), found('Unit', '/app', 'tests/Unit.run.xml'), found('Other', '/app', '.run/Other.run.xml')];

    expect(presetLabels(presets, [], false)).toEqual(['Unit (.run/Unit.run.xml)', 'Unit (tests/Unit.run.xml)', 'Other']);
  });
});
