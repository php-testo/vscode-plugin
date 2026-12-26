import { describe, expect, it } from 'vitest';
import {
  activePreset,
  activeWithFiles,
  builtInRunProfile,
  folderFiltersApply,
  readFolderFilter,
  recordedPreset,
  runFilterProfile,
  withActivePreset,
  foreignTestsNotice,
  presetProfiles,
  readActivePresets,
  wholeFolderRun,
  type ActivePresetRun,
} from '../../../src/testo/runPresets/activePreset';
import { applyProfile } from '../../../src/testo/profileRun';
import type { TestoProfile } from '../../../src/testo/profiles';

const PROFILE: TestoProfile = {
  name: 'Unit',
  source: 'workspace',
  kinds: ['run', 'debug', 'coverage', 'mutation'],
  types: ['test'],
  suites: ['Unit'],
  groups: ['db'],
  excludeGroups: ['slow'],
  settings: { runnerOptions: ['-q'] },
};

describe('wholeFolderRun (S14 criterion 12a)', () => {
  it('takes Run All as a whole-folder run, also with tests excluded', () => {
    expect(wholeFolderRun({ include: undefined })).toBe(true);
    expect(wholeFolderRun({ include: undefined, exclude: ['tests/ATest.php::adds'] })).toBe(true);
  });

  it('takes a run of chosen items as such, also a directory or a file that holds every test of the folder', () => {
    expect(wholeFolderRun({ include: ['tests/ATest.php', 'tests/BTest.php'] })).toBe(false);
    expect(wholeFolderRun({ include: ['tests/OnlyTest.php'] })).toBe(false);
  });

  it('takes a CodeLens run as a run of chosen items', () => {
    expect(wholeFolderRun({ include: undefined }, true)).toBe(false);
  });
});

describe('presetProfiles (S14 criteria 5, 6, 12, 12a)', () => {
  const active = (refusal?: string): ActivePresetRun => ({ profile: PROFILE, relativePath: '.run/Unit.run.xml', refusal: (kind) => (kind === 'coverage' ? refusal : undefined) });
  const presetOf = (folder: string): ActivePresetRun | undefined => ({ app: active('PHPDBG'), lib: active('unmapped') })[folder];

  it('gives each folder with an active preset its profile, with the filter only on a whole-folder run', () => {
    expect(presetProfiles(['app', 'web'], 'run', true, presetOf)).toMatchObject({ profiles: new Map([['app', PROFILE]]), files: new Map([['app', '.run/Unit.run.xml']]) });
    expect(presetProfiles(['app'], 'run', false, presetOf).profiles.get('app')).toEqual({ ...PROFILE, types: [], suites: [], groups: [], excludeGroups: [] });
  });

  it('says why the first preset that cannot run the kind stops the run, and nothing when each can', () => {
    expect(presetProfiles(['web', 'app', 'lib'], 'coverage', true, presetOf).refusal).toBe('PHPDBG');
    expect(presetProfiles(['app', 'lib'], 'run', true, presetOf).refusal).toBeUndefined();
  });

  // #646 a: the run of a preset's own profile, which checked the refusal before it started, records the file only.
  it('gives a run of a named profile only the files, to record, with no profile and no refusal', () => {
    expect(presetProfiles(['app', 'web'], 'coverage', false, presetOf, true)).toEqual({ profiles: new Map(), files: new Map([['app', '.run/Unit.run.xml']]), refusal: undefined });
  });
});

describe('recordedPreset (S14 criterion 12)', () => {
  const presets = [
    { folder: '/app', relativePath: '.run/Unit.run.xml' },
    { folder: '/lib', relativePath: '.run/Unit.run.xml' },
  ];

  it('finds the preset a run recorded for a folder by the folder and the file, whatever its label now', () => {
    expect(recordedPreset({ '/app': '.run/Unit.run.xml', '/lib': '.run/Unit.run.xml' }, '/lib', presets)).toBe(presets[1]);
  });

  it('finds none for a folder the run recorded none for, or a file that is gone', () => {
    expect(recordedPreset({ '/app': '.run/Unit.run.xml' }, '/lib', presets)).toBeUndefined();
    expect(recordedPreset({ '/app': '.run/Gone.run.xml' }, '/app', presets)).toBeUndefined();
    expect(recordedPreset(undefined, '/app', presets)).toBeUndefined();
  });
});

describe('builtInRunProfile (S14 criteria 12, 12a)', () => {
  it('keeps the active preset whole for a whole-folder run', () => {
    expect(builtInRunProfile(PROFILE, true)).toEqual(PROFILE);
  });

  it('drops types, suites, groups and excluded groups for a run of chosen items, and keeps the values', () => {
    expect(builtInRunProfile(PROFILE, false)).toEqual({ ...PROFILE, types: [], suites: [], groups: [], excludeGroups: [] });
  });
});

describe('foreignTestsNotice (S14 criterion 8)', () => {
  it('names the preset, its folder and the count of tests left out', () => {
    expect(foreignTestsNotice('Unit', 'app', 3)).toBe('Testo: preset «Unit» runs only tests of app; 3 tests were left out.');
  });
});

describe('the active preset of a folder (S14 criterion 11)', () => {
  it('reads the stored relative paths by folder, dropping what is not a string', () => {
    expect(readActivePresets({ '/app': '.run/Unit.run.xml', '/lib': 3 })).toEqual({ '/app': '.run/Unit.run.xml' });
    expect(readActivePresets(undefined)).toEqual({});
  });

  it('stores a new active preset for one folder and keeps the others; Default removes the folder', () => {
    const stored = { '/app': '.run/A.run.xml', '/lib': '.run/B.run.xml' };

    expect(withActivePreset(stored, '/app', '.run/C.run.xml')).toEqual({ '/app': '.run/C.run.xml', '/lib': '.run/B.run.xml' });
    expect(withActivePreset(stored, '/app', undefined)).toEqual({ '/lib': '.run/B.run.xml' });
  });

  it('finds the active preset among the folder presets by its file', () => {
    const presets = [{ relativePath: '.run/A.run.xml' }, { relativePath: '.run/Unit.run.xml' }];

    expect(activePreset('.run/Unit.run.xml', presets)).toBe(presets[1]);
  });

  it('falls back to Default when nothing is stored or the file is gone', () => {
    expect(activePreset(undefined, [{ relativePath: '.run/A.run.xml' }])).toBeUndefined();
    expect(activePreset('.run/Gone.run.xml', [{ relativePath: '.run/A.run.xml' }])).toBeUndefined();
  });
});

describe('activeWithFiles (criterion 11, #634)', () => {
  const stored = { '/a': '.run/A.run.xml', '/b': '.run/B.run.xml' };

  it('makes «Default» active in a folder read without the active preset’s file, so a file put back stays inactive', () => {
    expect(activeWithFiles(stored, new Map([['/a', ['.run/Other.run.xml']]]))).toEqual({ '/b': '.run/B.run.xml' });
  });

  it('keeps the active preset of a folder that still holds its file, and of a folder not read yet', () => {
    expect(activeWithFiles(stored, new Map([['/a', ['.run/A.run.xml']]]))).toBe(stored);
  });
});

describe('folder filters on «Default» (S20 criteria 2-4)', () => {
  const FILTER = { types: ['!bench'], suites: ['Unit'], groups: ['db, write'], excludeGroups: ['slow'] };
  const BASE = ['run', '-q', '-n', '--teamcity'];
  const processes = [{ leading: BASE, selectors: [] }];
  const targets = [[]];

  it('reads testo.filter.* as lists of strings, trimmed, empty entries and other values left out', () => {
    const values: Record<string, unknown> = {
      'filter.types': [' !bench ', '', 3],
      'filter.suites': 'Unit',
      'filter.groups': ['db, write'],
      'filter.excludeGroups': undefined,
    };
    expect(readFolderFilter((key) => values[key])).toEqual({ types: ['!bench'], suites: [], groups: ['db, write'], excludeGroups: [] });
  });

  it('applies to a whole-folder run of a built-in profile only (criteria 2, 3)', () => {
    expect(folderFiltersApply({ include: undefined }, false, false)).toBe(true);
    expect(folderFiltersApply({ include: undefined, exclude: ['x'] }, false, false)).toBe(true);
    // Chosen items or files, a CodeLens scope or «Run with Arguments…», a named profile's run.
    expect(folderFiltersApply({ include: ['tests/ATest.php'] }, false, false)).toBe(false);
    expect(folderFiltersApply({ include: undefined }, true, false)).toBe(false);
    expect(folderFiltersApply({ include: undefined }, false, true)).toBe(false);
  });

  it('sends the folder filters on a whole-folder run with no active preset, as a preset sends its own (criterion 2)', () => {
    const profile = runFilterProfile(undefined, true, FILTER);
    expect(applyProfile(processes, targets, profile).processes).toEqual([
      { parts: { leading: BASE, selectors: [], types: ['!bench'], filter: ['--suite', 'Unit', '--group', 'db, write', '--group', '!slow'] }, targets: [] },
    ]);
  });

  it('sends no folder filter on a run that is not the whole folder (criterion 3)', () => {
    expect(runFilterProfile(undefined, false, FILTER)).toBeUndefined();
  });

  it('sends only the active preset’s filter, none of the folder’s (criterion 4)', () => {
    expect(runFilterProfile(PROFILE, true, FILTER)).toBe(PROFILE);
    expect(runFilterProfile(PROFILE, false, FILTER)).toBe(PROFILE);
  });
});
