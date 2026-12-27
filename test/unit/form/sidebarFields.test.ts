import { describe, expect, it } from 'vitest';
import { fieldOf } from '../../../src/form/model/fields';
import { BROWSE, isEditorKey, SIDEBAR_FIELDS, sidebarNotes, sidebarRows, typedPhpPaths } from '../../../src/form/model/sidebarFields';

// S12 criteria 19, 22; S14 criteria 10, 20–23: the fields of the Settings view, their values and choices, and a refused edit.

const empty = { values: {}, detectedPhp: undefined, typedPhp: [], problems: {}, groups: [], suites: [], types: [] };

describe('Settings view fields (S14 criterion 20)', () => {
  it('lists PHP, config, the coverage engine and level, the filter group, then the Editor checkboxes of S13', () => {
    expect(SIDEBAR_FIELDS.map((field) => [field.key, field.label])).toEqual([
      ['php', 'PHP interpreter'],
      ['config', 'Configuration file'],
      ['coverage.engine', 'Coverage engine'],
      ['coverage.level', 'Coverage level'],
      ['types', 'Types'],
      ['suites', 'Suites'],
      ['groups', 'Groups'],
      ['excludeGroups', 'Exclude groups'],
      ['codeLens.run', 'Run lenses'],
      ['codeLens.history', 'Show history lens'],
      ['codeLens.coveringTests', 'Covering tests lens'],
      ['decorations.testFiles', 'Test file badge'],
    ]);
  });

  it('puts the filters under «Filter» and the four editor switches under «Editor», and nothing else (S13 criterion 3)', () => {
    const under = (section: string): string[] => SIDEBAR_FIELDS.filter((field) => field.section === section).map((field) => field.key);
    expect(under('Filter')).toEqual(['types', 'suites', 'groups', 'excludeGroups']);
    expect(under('Editor')).toEqual(['codeLens.run', 'codeLens.history', 'codeLens.coveringTests', 'decorations.testFiles']);
  });

  it('gives each field a codicon and the S11 flag hint as its tooltip, and each editor switch the lens it hides', () => {
    const editorHints: Record<string, string> = {};
    for (const field of SIDEBAR_FIELDS) {
      expect(field.icon, field.key).toMatch(/^[a-z-]+$/);
      if (isEditorKey(field.key)) {
        editorHints[field.key] = field.hint;
      } else {
        expect(field.hint, field.key).toBe(fieldOf(field.key).note);
      }
    }
    expect(editorHints).toEqual({
      'codeLens.run': '«Run group …», «Run suite …» and «Run all» above groups and suite configs',
      'codeLens.history': '«Show history» above each test an archived run holds',
      'codeLens.coveringTests': '«N covering tests» above code the shown coverage run covered',
      'decorations.testFiles': 'The «T» badge on Testo test files in the Explorer',
    });
  });

  it('uses a PHP combo box, Browse… on the config, choices for coverage, lists for the filters and checkboxes for the editor', () => {
    expect(Object.fromEntries(SIDEBAR_FIELDS.map((field) => [field.key, field.control]))).toEqual({
      php: 'php',
      config: 'file',
      'coverage.engine': 'choice',
      'coverage.level': 'choice',
      types: 'list',
      suites: 'list',
      groups: 'list',
      excludeGroups: 'list',
      'codeLens.run': 'checkbox',
      'codeLens.history': 'checkbox',
      'codeLens.coveringTests': 'checkbox',
      'decorations.testFiles': 'checkbox',
    });
  });
});

describe('sidebarRows', () => {
  it('offers the detected PHP, then the typed paths, then Browse…', () => {
    const php = sidebarRows({ ...empty, detectedPhp: '/usr/bin/php8.4', typedPhp: ['/opt/php/bin/php', 'C:\\php\\php.exe'] })[0];
    expect(php?.value).toBe('');
    expect(php?.choices).toEqual([
      { value: '', label: 'Detected: /usr/bin/php8.4' },
      { value: '/opt/php/bin/php', label: '/opt/php/bin/php' },
      { value: 'C:\\php\\php.exe', label: 'C:\\php\\php.exe' },
      { value: BROWSE, label: 'Browse…' },
    ]);
  });

  it('lists the PHP the folder uses among the choices when no folder typed it, such as a user setting', () => {
    const php = sidebarRows({ ...empty, values: { php: '/usr/local/bin/php' }, typedPhp: ['/opt/php/bin/php'] })[0];
    expect(php?.value).toBe('/usr/local/bin/php');
    expect(php?.choices?.map((choice) => choice.value)).toEqual(['', '/opt/php/bin/php', '/usr/local/bin/php', BROWSE]);
  });

  it('says «Detected: not found» when no PHP was found', () => {
    expect(sidebarRows(empty)[0]?.choices?.[0]).toEqual({ value: '', label: 'Detected: not found' });
  });

  it('shows the folder values while «Default» is shown, a missing one empty', () => {
    const rows = sidebarRows({
      ...empty,
      values: { php: '/opt/php/bin/php', 'coverage.engine': 'pcov', 'coverage.level': 'branch', 'codeLens.run': true },
      typedPhp: ['/opt/php/bin/php'],
    });
    const value = (key: string): unknown => rows.find((row) => row.key === key)?.value;
    expect(value('php')).toBe('/opt/php/bin/php');
    expect(value('config')).toBe('');
    expect(value('coverage.engine')).toBe('pcov');
    expect(value('coverage.level')).toBe('branch');
    expect(value('codeLens.run')).toBe(true);
    expect(value('codeLens.history')).toBe(false);
  });

  it('offers every coverage engine the setting takes', () => {
    expect(sidebarRows(empty).find((row) => row.key === 'coverage.engine')?.choices).toEqual([
      { value: 'xdebug', label: 'Xdebug' },
      { value: 'pcov', label: 'PCOV' },
      { value: 'turbocov', label: 'Turbocov' },
      { value: 'none', label: 'None' },
    ]);
  });

  it('offers the coverage levels Auto, Line, Branch and Path (S14 criterion 20)', () => {
    expect(sidebarRows(empty).find((row) => row.key === 'coverage.level')?.choices).toEqual([
      { value: 'auto', label: 'Auto' },
      { value: 'line', label: 'Line' },
      { value: 'branch', label: 'Branch' },
      { value: 'path', label: 'Path' },
    ]);
  });

  it('edits the filters while «Default» is shown and shows the folder filters, entry by entry (S20 criterion 1)', () => {
    const rows = sidebarRows({ ...empty, values: { types: ['!bench'], suites: ['Unit'], groups: ['db, write'], excludeGroups: ['slow'] } });
    expect(rows.filter((row) => 'disabled' in row)).toEqual([]);
    expect(rows.filter((row) => row.section === 'Filter').map((row) => [row.key, row.value])).toEqual([
      ['types', ['!bench']],
      ['suites', ['Unit']],
      ['groups', ['db, write']],
      ['excludeGroups', ['slow']],
    ]);
  });

  it('offers the #[Group] names of the test tree on Groups and Exclude groups only (S14 criterion 22)', () => {
    const rows = sidebarRows({ ...empty, groups: ['slow', 'db, write'] });
    const offered = (key: string): unknown => rows.find((row) => row.key === key)?.choices;
    const names = [
      { value: 'slow', label: 'slow' },
      { value: 'db, write', label: 'db, write' },
    ];
    expect(offered('groups')).toEqual(names);
    expect(offered('excludeGroups')).toEqual(names);
  });

  it('offers the suite names of the folder config on Suites, as given (S20 criterion 6)', () => {
    const rows = sidebarRows({ ...empty, suites: ['Unit', 'Feature'] });
    expect(rows.find((row) => row.key === 'suites')?.choices).toEqual([
      { value: 'Unit', label: 'Unit' },
      { value: 'Feature', label: 'Feature' },
    ]);
  });

  it("offers test, inline and bench on Types, then each other type of the folder's tests, once (S20 criterion 7)", () => {
    const offered = (types: readonly string[]): unknown => sidebarRows({ ...empty, types }).find((row) => row.key === 'types')?.choices;
    expect(offered([])).toEqual([
      { value: 'test', label: 'test' },
      { value: 'inline', label: 'inline' },
      { value: 'bench', label: 'bench' },
    ]);
    expect(offered(['bench', 'rector-fixture', 'rector-fixture'])).toEqual([
      { value: 'test', label: 'test' },
      { value: 'inline', label: 'inline' },
      { value: 'bench', label: 'bench' },
      { value: 'rector-fixture', label: 'rector-fixture' },
    ]);
  });

  it('offers the same suites and types while a preset is shown (S20 criterion 6, 7)', () => {
    const rows = sidebarRows({ ...empty, suites: ['Unit'], types: ['rector-fixture'], preset: { interpreterName: undefined, interpreterPath: undefined } });
    expect(rows.find((row) => row.key === 'suites')?.choices).toEqual([{ value: 'Unit', label: 'Unit' }]);
    expect(rows.find((row) => row.key === 'types')?.choices).toHaveLength(4);
  });

  it('keeps a refused field as typed, with its reason (S12 criterion 22)', () => {
    const rows = sidebarRows({ ...empty, values: { config: 'old' }, problems: { config: { typed: 'new', reason: 'No folder is open.' } } });
    expect(rows.find((row) => row.key === 'config')).toMatchObject({ value: 'new', problem: 'No folder is open.' });
  });
});

describe('sidebarRows of a shown preset (S14 criteria 10, 21)', () => {
  const preset = {
    ...empty,
    values: {
      config: 'tests/testo.php',
      'coverage.engine': 'pcov',
      'coverage.level': 'line',
      types: ['test', '!bench'],
      suites: ['Unit'],
      groups: ['db, write'],
      excludeGroups: ['slow'],
      'codeLens.run': true,
    },
    typedPhp: ['/opt/php/bin/php'],
  };

  it('shows the preset values, its filter lists entry by entry', () => {
    const rows = sidebarRows({ ...preset, preset: { interpreterName: undefined, interpreterPath: undefined } });
    expect(Object.fromEntries(rows.slice(1, 8).map((row) => [row.key, row.value]))).toEqual({
      config: 'tests/testo.php',
      'coverage.engine': 'pcov',
      'coverage.level': 'line',
      types: ['test', '!bench'],
      suites: ['Unit'],
      groups: ['db, write'],
      excludeGroups: ['slow'],
    });
  });

  it('makes every field of a shown preset editable, its filters included (S14 criteria 13, 22)', () => {
    const rows = sidebarRows({ ...preset, preset: { interpreterName: undefined, interpreterPath: undefined } });
    expect(rows.filter((row) => 'disabled' in row)).toEqual([]);
  });

  it('shows the folder PHP for a preset that names no interpreter', () => {
    const php = sidebarRows({ ...preset, values: { ...preset.values, php: '/opt/php/bin/php' }, preset: { interpreterName: undefined, interpreterPath: undefined } })[0];
    expect(php?.value).toBe('/opt/php/bin/php');
    expect(php?.choices?.[0]).toEqual({ value: '', label: 'Detected: not found' });
  });

  it('reads «<name> → <path>» for a named interpreter with a path, then offers the typed paths and Browse…', () => {
    const php = sidebarRows({ ...preset, preset: { interpreterName: 'PHP 8.4', interpreterPath: 'C:\\php\\php.exe' } })[0];
    expect(php?.value).toBe('');
    expect(php?.choices).toEqual([
      { value: '', label: 'PHP 8.4 → C:\\php\\php.exe' },
      { value: '/opt/php/bin/php', label: '/opt/php/bin/php' },
      { value: BROWSE, label: 'Browse…' },
    ]);
  });

  it('shows the «<name> → …» entry, not the folder PHP, for a named interpreter, and lists the folder PHP to pick', () => {
    const php = sidebarRows({ ...preset, values: { ...preset.values, php: '/usr/bin/php' }, preset: { interpreterName: 'PHP 8.4', interpreterPath: undefined } })[0];
    expect(php?.value).toBe('');
    expect(php?.choices?.map((choice) => choice.value)).toEqual(['', '/opt/php/bin/php', '/usr/bin/php', BROWSE]);
  });


  it('shows a preset value over an edit refused while «Default» was shown, and that edit again on «Default»', () => {
    const problems = { config: { typed: 'missing.php', reason: 'No folder is open.' } };
    const shown = sidebarRows({ ...preset, problems, preset: { interpreterName: undefined, interpreterPath: undefined } });
    expect(shown.find((row) => row.key === 'config')).not.toHaveProperty('problem');
    expect(shown.find((row) => row.key === 'config')?.value).toBe('tests/testo.php');
    expect(sidebarRows({ ...empty, problems }).find((row) => row.key === 'config')?.value).toBe('missing.php');
  });

  it('reads «<name> → pick a PHP» for a named interpreter without a path', () => {
    const php = sidebarRows({ ...preset, preset: { interpreterName: 'PHP 8.4', interpreterPath: undefined } })[0];
    expect(php?.choices?.[0]).toEqual({ value: '', label: 'PHP 8.4 → pick a PHP' });
  });

  it('lists a coverage engine the extension does not run, such as PHPDBG, as the preset holds it (S14 criterion 6)', () => {
    const rows = sidebarRows({ ...preset, values: { ...preset.values, 'coverage.engine': 'PHPDBG' }, preset: { interpreterName: undefined, interpreterPath: undefined } });
    const engine = rows.find((row) => row.key === 'coverage.engine');
    expect(engine?.value).toBe('PHPDBG');
    expect(engine?.choices?.map((choice) => choice.value)).toEqual(['xdebug', 'pcov', 'turbocov', 'PHPDBG']);
  });

  it('offers no «None» engine on a preset: PhpStorm has none, and a preset with it could not run Coverage (S14 criteria 6, 14)', () => {
    const rows = sidebarRows({ ...preset, values: { ...preset.values, 'coverage.engine': 'pcov' }, preset: { interpreterName: undefined, interpreterPath: undefined } });
    expect(rows.find((row) => row.key === 'coverage.engine')?.choices).toEqual([
      { value: 'xdebug', label: 'Xdebug' },
      { value: 'pcov', label: 'PCOV' },
      { value: 'turbocov', label: 'Turbocov' },
    ]);
  });
});

describe('sidebarNotes', () => {
  it('says under Filter that the filters apply when the whole folder runs while «Default» is shown, and nothing for a preset (S20 criterion 1)', () => {
    expect(sidebarNotes(undefined)).toEqual({ Filter: 'Applies when the whole folder runs' });
    expect(sidebarNotes({ interpreterName: undefined, interpreterPath: undefined })).toEqual({});
  });
});

describe('typedPhpPaths', () => {
  it('collects the PHP paths set at any level of any folder, once each, in the order met', () => {
    expect(typedPhpPaths(['/opt/php', '', undefined, 42, ' /opt/php ', 'C:\\php\\php.exe'])).toEqual(['/opt/php', 'C:\\php\\php.exe']);
  });
});

