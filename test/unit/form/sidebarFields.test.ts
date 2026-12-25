import { describe, expect, it } from 'vitest';
import { fieldOf } from '../../../src/form/model/fields';
import { BROWSE, isEditorKey, SIDEBAR_FIELDS, sidebarRows, typedPhpPaths } from '../../../src/form/model/sidebarFields';

// S12 criteria 19, 22: the fields of the Settings view, their values and PHP choices, and a refused edit.

const empty = { values: {}, detectedPhp: undefined, typedPhp: [], problems: {} };

describe('Settings view fields (S12 criterion 19)', () => {
  it('lists the eight fields, then the Editor checkboxes of S13, in the order of the specs, with their labels', () => {
    expect(SIDEBAR_FIELDS.map((field) => [field.key, field.label])).toEqual([
      ['php', 'PHP interpreter'],
      ['phpOptions', 'Interpreter options'],
      ['executable', 'Testo executable'],
      ['config', 'Configuration file'],
      ['cwd', 'Working directory'],
      ['runnerOptions', 'Test runner options'],
      ['coverage.engine', 'Coverage engine'],
      ['reports.html', 'HTML report'],
      ['reports.junit', 'JUnit report'],
      ['codeLens.run', 'Run lenses'],
      ['codeLens.history', 'Show history lens'],
      ['codeLens.coveringTests', 'Covering tests lens'],
      ['decorations.testFiles', 'Test file badge'],
    ]);
  });

  it('puts the four editor switches under the heading «Editor», and nothing else (S13 criterion 3)', () => {
    expect(SIDEBAR_FIELDS.filter((field) => field.section === 'Editor').map((field) => field.key)).toEqual([
      'codeLens.run',
      'codeLens.history',
      'codeLens.coveringTests',
      'decorations.testFiles',
    ]);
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

  it('uses a PHP combo box, Browse… on the config, a choice for the engine and checkboxes for the reports', () => {
    expect(Object.fromEntries(SIDEBAR_FIELDS.map((field) => [field.key, field.control]))).toEqual({
      php: 'php',
      phpOptions: 'text',
      executable: 'text',
      config: 'file',
      cwd: 'text',
      runnerOptions: 'text',
      'coverage.engine': 'choice',
      'reports.html': 'checkbox',
      'reports.junit': 'checkbox',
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

  it('shows the folder values: lists as one line of arguments, booleans as checks', () => {
    const rows = sidebarRows({
      ...empty,
      values: {
        php: '/opt/php/bin/php',
        phpOptions: ['-dmemory_limit=1G', '-d', 'error_log=/tmp/a b.log'],
        executable: 'vendor/bin/testo',
        'coverage.engine': 'pcov',
        'reports.html': true,
      },
      typedPhp: ['/opt/php/bin/php'],
    });
    const value = (key: string): unknown => rows.find((row) => row.key === key)?.value;
    expect(value('php')).toBe('/opt/php/bin/php');
    expect(value('phpOptions')).toBe('-dmemory_limit=1G -d "error_log=/tmp/a b.log"');
    expect(value('executable')).toBe('vendor/bin/testo');
    expect(value('config')).toBe('');
    expect(value('coverage.engine')).toBe('pcov');
    expect(value('reports.html')).toBe(true);
    expect(value('reports.junit')).toBe(false);
  });

  it('offers every coverage engine the setting takes', () => {
    expect(sidebarRows(empty).find((row) => row.key === 'coverage.engine')?.choices).toEqual([
      { value: 'xdebug', label: 'Xdebug' },
      { value: 'pcov', label: 'PCOV' },
      { value: 'none', label: 'None' },
    ]);
  });

  it('keeps a refused field as typed, with its reason (criterion 22)', () => {
    const rows = sidebarRows({ ...empty, values: { cwd: 'old' }, problems: { cwd: { typed: 'new', reason: 'No folder is open.' } } });
    expect(rows.find((row) => row.key === 'cwd')).toMatchObject({ value: 'new', problem: 'No folder is open.' });
  });
});

describe('typedPhpPaths', () => {
  it('collects the PHP paths set at any level of any folder, once each, in the order met', () => {
    expect(typedPhpPaths(['/opt/php', '', undefined, 42, ' /opt/php ', 'C:\\php\\php.exe'])).toEqual(['/opt/php', 'C:\\php\\php.exe']);
  });
});

