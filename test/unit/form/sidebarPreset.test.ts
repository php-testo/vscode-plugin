import { describe, expect, it } from 'vitest';
import { sidebarSettingKey, sidebarWriteTarget, type SidebarKey } from '../../../src/form/model/sidebarFields';
import { presetEntries, presetSidebarValues, withInterpreter } from '../../../src/form/model/sidebarPreset';
import { DEFAULT_PRESET_VALUES } from '../../../src/testo/runPresets/values';

// S14 criteria 9, 10, 21: what the Settings view shows of a preset, how it lists them, and where a picked PHP goes.

describe('presetSidebarValues (criterion 10)', () => {
  it('gives the fields of the view the values of a preset with nothing saved: IDEA’s defaults', () => {
    expect(presetSidebarValues(DEFAULT_PRESET_VALUES)).toEqual({
      config: '',
      'coverage.engine': 'xdebug',
      'coverage.level': 'auto',
      types: [],
      suites: [],
      groups: [],
      excludeGroups: [],
    });
  });

  it('gives a preset’s config, engine, level and filter lists as the preset holds them', () => {
    const values = {
      ...DEFAULT_PRESET_VALUES,
      config: 'tests/testo.php',
      coverageEngine: 'pcov' as const,
      coverageLevel: 'branch' as const,
      types: ['test'],
      suites: ['Unit'],
      groups: ['db, write'],
      excludeGroups: ['slow'],
    };
    expect(presetSidebarValues(values)).toEqual({
      config: 'tests/testo.php',
      'coverage.engine': 'pcov',
      'coverage.level': 'branch',
      types: ['test'],
      suites: ['Unit'],
      groups: ['db, write'],
      excludeGroups: ['slow'],
    });
  });

  it('gives an engine the extension does not run by the name the file holds (criterion 6)', () => {
    expect(presetSidebarValues({ ...DEFAULT_PRESET_VALUES, coverageEngine: { unsupported: 'PHPDBG' } })['coverage.engine']).toBe('PHPDBG');
  });
});

describe('presetEntries (criterion 9)', () => {
  const found = [
    { name: 'Unit', relativePath: '.run/Unit.run.xml', folder: '/app' },
    { name: 'all', relativePath: 'all.run.xml', folder: '/app' },
    { name: 'Api', relativePath: '.run/Api.run.xml', folder: '/other' },
    { name: 'Unit', relativePath: 'tests/Unit.run.xml', folder: '/app' },
  ];

  it('lists the presets of the folder by name, then by path, each with its relative path', () => {
    expect(presetEntries(found, '/app')).toEqual([
      { name: 'all', relativePath: 'all.run.xml' },
      { name: 'Unit', relativePath: '.run/Unit.run.xml' },
      { name: 'Unit', relativePath: 'tests/Unit.run.xml' },
    ]);
  });
});

describe('withInterpreter (criterion 21)', () => {
  it('maps the name to the path and keeps the other names', () => {
    expect(withInterpreter({ 'PHP 8.3': '/usr/bin/php8.3' }, 'PHP 8.4', '/usr/bin/php8.4')).toEqual({
      'PHP 8.3': '/usr/bin/php8.3',
      'PHP 8.4': '/usr/bin/php8.4',
    });
  });

  it('starts a map from a missing or broken setting, dropping entries that are not paths', () => {
    expect(withInterpreter(undefined, 'PHP 8.4', '/usr/bin/php8.4')).toEqual({ 'PHP 8.4': '/usr/bin/php8.4' });
    expect(withInterpreter({ bad: 3 }, 'PHP 8.4', 'C:\\php\\php.exe')).toEqual({ 'PHP 8.4': 'C:\\php\\php.exe' });
  });
});

describe('sidebarSettingKey (S20 criterion 1)', () => {
  it('names the testo.filter.* key of each filter and the key itself of every other field', () => {
    expect(['types', 'suites', 'groups', 'excludeGroups', 'config', 'coverage.engine', 'codeLens.run'].map((key) => sidebarSettingKey(key as SidebarKey))).toEqual([
      'filter.types',
      'filter.suites',
      'filter.groups',
      'filter.excludeGroups',
      'config',
      'coverage.engine',
      'codeLens.run',
    ]);
  });
});

describe('sidebarWriteTarget (criteria 21, 23)', () => {
  it('writes every field, the filters too, to the folder settings while «Default» is shown (S20 criterion 1)', () => {
    expect(['php', 'config', 'coverage.engine', 'coverage.level', 'codeLens.run'].map((key) => sidebarWriteTarget(key as SidebarKey, undefined))).toEqual([
      'setting',
      'setting',
      'setting',
      'setting',
      'setting',
    ]);
    expect(['types', 'suites', 'groups', 'excludeGroups'].map((key) => sidebarWriteTarget(key as SidebarKey, undefined))).toEqual(['setting', 'setting', 'setting', 'setting']);
  });

  it('maps a picked PHP to the interpreter name of a shown preset, and writes the folder PHP for one without a name', () => {
    expect(sidebarWriteTarget('php', { interpreterName: 'PHP 8.4' })).toBe('interpreter');
    expect(sidebarWriteTarget('php', { interpreterName: undefined })).toBe('setting');
  });

  it('writes the editor switches of a shown preset’s folder, and its run values and filters into the preset, to wait for Save (S14 criterion 13)', () => {
    expect(sidebarWriteTarget('decorations.testFiles', { interpreterName: 'PHP 8.4' })).toBe('setting');
    expect(
      ['config', 'coverage.engine', 'coverage.level', 'types', 'suites', 'groups', 'excludeGroups'].map((key) => sidebarWriteTarget(key as SidebarKey, { interpreterName: undefined })),
    ).toEqual(['preset', 'preset', 'preset', 'preset', 'preset', 'preset', 'preset']);
  });
});
