import * as path from 'node:path';
import { describe, expect, it } from 'vitest';
import { browsedValue, editOf } from '../../../src/form/model/sidebarEdits';

// S12 criteria 19, 21, 22; S14 criteria 20, 22: what an edit in the Settings view writes, or why it writes nothing.

describe('editOf (S12 criteria 21, 22)', () => {
  it('writes a text trimmed and removes the key when it is empty', () => {
    expect(editOf('config', '  tests/testo.php  ')).toEqual({ value: 'tests/testo.php' });
    expect(editOf('config', '   ')).toEqual({ value: undefined });
  });

  it('writes the engine and the level only when the setting takes them', () => {
    expect(editOf('coverage.engine', 'pcov')).toEqual({ value: 'pcov' });
    expect(editOf('coverage.engine', 'turbocov')).toEqual({ value: 'turbocov' });
    expect(editOf('coverage.engine', 'phpdbg')).toEqual({ reason: 'phpdbg is not one of xdebug, pcov, turbocov, none.' });
    expect(editOf('coverage.level', 'branch')).toEqual({ value: 'branch' });
    expect(editOf('coverage.level', 'full')).toEqual({ reason: 'full is not one of auto, line, branch, path.' });
  });

  it('writes an editor switch as it is (S13 criterion 3)', () => {
    expect(editOf('codeLens.history', false)).toEqual({ value: false });
    expect(editOf('decorations.testFiles', true)).toEqual({ value: true });
  });

  it('writes a filter entry by entry, trimmed, empty ones left out, never split on a comma (S14 criterion 22)', () => {
    expect(editOf('groups', [' db, write ', '', 'slow'])).toEqual({ value: ['db, write', 'slow'] });
  });

  it('removes the folder key of a filter left with no entry, as a cleared text (S20 criterion 1)', () => {
    expect(editOf('types', [])).toEqual({ value: undefined });
    expect(editOf('excludeGroups', ['  '])).toEqual({ value: undefined });
  });

  it('refuses a value of the wrong kind', () => {
    expect(editOf('codeLens.run', 'yes')).toEqual({ reason: 'Run lenses takes on or off.' });
    expect(editOf('config', true)).toEqual({ reason: 'Configuration file takes a text.' });
    expect(editOf('config', ['a'])).toEqual({ reason: 'Configuration file takes a text.' });
    expect(editOf('suites', 'Unit')).toEqual({ reason: 'Suites takes a list.' });
  });
});

describe('browsedValue (S12 criterion 19, «Browse…»)', () => {
  const folder = path.join(path.sep, 'work', 'app');

  it('writes a config file inside the folder relative to it, with forward slashes', () => {
    expect(browsedValue('config', folder, path.join(folder, 'tests', 'testo.php'))).toBe('tests/testo.php');
  });

  it('writes a config file outside the folder, and every PHP binary, as picked', () => {
    const outside = path.join(path.sep, 'work', 'shared', 'testo.php');
    expect(browsedValue('config', folder, outside)).toBe(outside);
    const php = path.join(folder, 'bin', 'php');
    expect(browsedValue('php', folder, php)).toBe(php);
  });
});
