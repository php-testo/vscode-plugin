import { describe, expect, it } from 'vitest';
import { draftEdited, draftState, presetFilePath, savedDraftFile, saveAsNameProblem, shownPresetValues, withDraftEdit } from '../../../src/form/model/presetDraft';
import { readRunFile } from '../../../src/testo/runPresets/runFile';
import { DEFAULT_PRESET_VALUES, type PresetValues } from '../../../src/testo/runPresets/values';

// S14 criteria 13, 15: the edited state of a shown preset, the values Save As… writes and the names it refuses.

const arithmetic: PresetValues = { ...DEFAULT_PRESET_VALUES, groups: ['arithmetic'], runnerOptions: ['-q', '--teamcity'], interpreterName: 'PHP 8.4' };

describe('A preset edit in the Settings view (S14 criterion 13)', () => {
  it('puts a run field and a filter into the values the file will hold, leaving the rest as read', () => {
    const edited = withDraftEdit(withDraftEdit(arithmetic, 'config', 'tests/testo.php'), 'groups', ['arithmetic', 'slow, heavy']);
    expect(edited).toEqual({ ...arithmetic, config: 'tests/testo.php', groups: ['arithmetic', 'slow, heavy'] });
  });

  it('takes the coverage engine and level, types, suites and exclude groups', () => {
    const edited = [
      ['coverage.engine', 'pcov'],
      ['coverage.level', 'branch'],
      ['types', ['test']],
      ['suites', ['Unit']],
      ['excludeGroups', ['slow']],
    ] as const;
    const values = edited.reduce<PresetValues>((current, [key, value]) => withDraftEdit(current, key, value), arithmetic);
    expect(values).toEqual({ ...arithmetic, coverageEngine: 'pcov', coverageLevel: 'branch', types: ['test'], suites: ['Unit'], excludeGroups: ['slow'] });
  });

  it('trims a text and each list entry, and drops an empty entry, as an edit of «Default» does', () => {
    expect(withDraftEdit(withDraftEdit(arithmetic, 'config', '  testo.php '), 'suites', [' Unit ', '  '])).toEqual({ ...arithmetic, config: 'testo.php', suites: ['Unit'] });
  });

  it('keeps an engine the extension does not run as the file names it', () => {
    expect(withDraftEdit({ ...arithmetic, coverageEngine: { unsupported: 'PHPDBG' } }, 'coverage.engine', 'PHPDBG').coverageEngine).toEqual({ unsupported: 'PHPDBG' });
  });

  it('takes turbocov, the folder setting a Save As… of «Default» keeps (S16 criteria 1, 8)', () => {
    expect(withDraftEdit(arithmetic, 'coverage.engine', 'turbocov').coverageEngine).toBe('turbocov');
    expect(shownPresetValues(undefined, { 'coverage.engine': 'turbocov' }).coverageEngine).toBe('turbocov');
  });

  it('ignores the «None» engine, which a preset cannot hold (S14 criteria 6, 14)', () => {
    expect(withDraftEdit({ ...arithmetic, coverageEngine: 'pcov' }, 'coverage.engine', 'none')).toEqual({ ...arithmetic, coverageEngine: 'pcov' });
  });

  it('is edited while a field differs from the file and not once it is set back', () => {
    expect(draftEdited(arithmetic, arithmetic)).toBe(false);
    const edited = withDraftEdit(arithmetic, 'groups', ['arithmetic', 'slow']);
    expect(draftEdited(arithmetic, edited)).toBe(true);
    expect(draftEdited(arithmetic, withDraftEdit(edited, 'groups', ['arithmetic']))).toBe(false);
  });
});

describe('The values Save As… writes (S14 criterion 15)', () => {
  it('holds a shown preset as shown', () => {
    expect(shownPresetValues(arithmetic, {})).toEqual(arithmetic);
  });

  it('holds the folder values the Default view shows, and IDEA defaults for what it does not show', () => {
    const values = shownPresetValues(undefined, { config: 'testo.php', 'coverage.engine': 'pcov', 'coverage.level': 'line', php: '/usr/bin/php' });
    expect(values).toEqual({ ...DEFAULT_PRESET_VALUES, config: 'testo.php', coverageEngine: 'pcov', coverageLevel: 'line' });
  });

  it('holds the folder filters the Default view shows, entry by entry, other values left out (S20 criterion 5)', () => {
    const values = shownPresetValues(undefined, { types: ['!bench'], suites: ['Unit'], groups: ['db, write', 3], excludeGroups: 'slow' });
    expect(values).toEqual({ ...DEFAULT_PRESET_VALUES, types: ['!bench'], suites: ['Unit'], groups: ['db, write'] });
  });

  it('leaves out a folder value that is not one a preset can hold', () => {
    expect(shownPresetValues(undefined, { config: 7, 'coverage.engine': 'phpdbg', 'coverage.level': 'nope' })).toEqual(DEFAULT_PRESET_VALUES);
  });
});

describe('The name Save As… asks for (S14 criterion 15)', () => {
  const presets = ['Arithmetic preset', 'Docker preset'];

  it('takes a new name', () => {
    expect(saveAsNameProblem('Slow tests', presets, false)).toBeUndefined();
  });

  it('refuses an empty name', () => {
    expect(saveAsNameProblem('  ', presets, false)).toBe('Enter a name.');
  });

  it('refuses the name of a built-in profile', () => {
    for (const name of ['Run', 'Debug', 'Coverage', 'Mutation']) {
      expect(saveAsNameProblem(name, presets, false)).toBe(`«${name}» is the name of a built-in profile.`);
    }
  });

  it('refuses a name a preset of the folder has', () => {
    expect(saveAsNameProblem('Docker preset', presets, false)).toBe('A preset of this folder is already named «Docker preset».');
  });

  it('refuses a name Windows keeps for a device, whose file would write nowhere', () => {
    for (const name of ['CON', 'nul', 'Com1', 'LPT9', 'aux']) {
      expect(saveAsNameProblem(name, presets, false)).toBe(`«${name}» is a name Windows keeps for a device.`);
    }
    expect(saveAsNameProblem('Console', presets, false)).toBeUndefined();
  });

  it('refuses a name with a control character', () => {
    expect(saveAsNameProblem('Slow\ttests', presets, false)).toBe('A name cannot hold control characters.');
  });

  it('refuses a name whose file exists', () => {
    expect(saveAsNameProblem('Old', presets, true)).toBe('.run/Old.run.xml already exists.');
  });
});

describe('The file Save As… writes (S14 criterion 15, assumption 3)', () => {
  it('is .run/<name>.run.xml', () => {
    expect(presetFilePath('Slow tests')).toBe('.run/Slow tests.run.xml');
  });

  it('turns the characters a file name cannot hold into _', () => {
    expect(presetFilePath('a/b\\c:d*e?f"g<h>i|j')).toBe('.run/a_b_c_d_e_f_g_h_i_j.run.xml');
  });

  it('trims the name', () => {
    expect(presetFilePath('  Slow  ')).toBe('.run/Slow.run.xml');
  });
});

describe('draftState (S14 criteria 13, 17, 18)', () => {
  const shown = { relativePath: '.run/Arithmetic.run.xml', values: arithmetic };
  const edited = withDraftEdit(arithmetic, 'groups', ['slow']);

  it('shows the file while nothing is edited', () => {
    expect(draftState(undefined, shown)).toEqual({ values: arithmetic, edited: false, changedOnDisk: false, keep: false });
  });

  it('shows the edits and marks the preset edited', () => {
    expect(draftState({ relativePath: shown.relativePath, base: arithmetic, values: edited }, shown)).toEqual({ values: edited, edited: true, changedOnDisk: false, keep: true });
  });

  it('drops edits set back to the file', () => {
    expect(draftState({ relativePath: shown.relativePath, base: arithmetic, values: arithmetic }, shown).keep).toBe(false);
  });

  it('keeps the edits when the file changes on disk, and says so', () => {
    const changed = { ...shown, values: { ...arithmetic, config: 'other.php' } };
    expect(draftState({ relativePath: shown.relativePath, base: arithmetic, values: edited }, changed)).toEqual({ values: edited, edited: true, changedOnDisk: true, keep: true });
  });

  it('keeps the edits while their preset, still the active one, is missing from the list for a moment: its file broken or locked (criteria 11, 18)', () => {
    const draft = { relativePath: shown.relativePath, base: arithmetic, values: edited };
    expect(draftState(draft, undefined, shown.relativePath)).toEqual({ values: undefined, edited: false, changedOnDisk: false, keep: true });
  });

  it('drops edits of another preset or of «Default»', () => {
    const draft = { relativePath: '.run/Other.run.xml', base: arithmetic, values: edited };
    expect(draftState(draft, shown)).toEqual({ values: arithmetic, edited: false, changedOnDisk: false, keep: false });
    expect(draftState(draft, undefined)).toEqual({ values: undefined, edited: false, changedOnDisk: false, keep: false });
  });
});

describe('savedDraftFile (S14 criteria 14, 18)', () => {
  const CONTEXT = { folder: '/project', home: '/home/me' };
  const file = (level: string): string =>
    [
      '<component name="ProjectRunConfigurationManager">',
      '  <configuration default="false" name="Unit" type="TestoRunConfiguration">',
      `    <TestoRunnerSettings options="-q" coverage_level="${level}" />`,
      '    <method v="2" />',
      '  </configuration>',
      '</component>',
      '',
    ].join('\n');
  const valuesOf = (text: string): PresetValues => {
    const read = readRunFile(text, CONTEXT);
    if (read.kind !== 'preset') {
      throw new Error(`not a preset: ${read.kind}`);
    }
    return read.values;
  };

  it('writes only the fields the draft changed, and keeps a field changed on disk since the first edit', () => {
    const base = valuesOf(file('line'));
    const draft = { relativePath: '.run/Unit.run.xml', base, values: withDraftEdit(base, 'groups', ['db']) };
    const saved = savedDraftFile(file('branch'), draft, CONTEXT);
    if (!('text' in saved)) {
      throw new Error(saved.reason);
    }
    expect(valuesOf(saved.text)).toMatchObject({ coverageLevel: 'branch', groups: ['db'] });
  });

  it('writes a field the draft changed over the value on disk', () => {
    const base = valuesOf(file('line'));
    const draft = { relativePath: '.run/Unit.run.xml', base, values: withDraftEdit(base, 'coverage.level', 'path') };
    const saved = savedDraftFile(file('branch'), draft, CONTEXT);
    expect('text' in saved && valuesOf(saved.text).coverageLevel).toBe('path');
  });

  it('refuses a file that no longer holds a Testo preset, so it stays as it is', () => {
    const base = valuesOf(file('line'));
    expect(savedDraftFile('<component><configuration', { relativePath: '.run/Unit.run.xml', base, values: base }, CONTEXT)).toHaveProperty('reason');
  });
});
