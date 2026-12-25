import * as path from 'node:path';
import { describe, expect, it } from 'vitest';
import { browsedValue, editOf } from '../../../src/form/model/sidebarEdits';
import { argumentsText } from '../../../src/form/model/sidebarFields';

// S12 criteria 19, 21, 22: what an edit in the Settings view writes, or why it writes nothing.

describe('editOf (criteria 21, 22)', () => {
  it('writes a text trimmed and removes the key when it is empty', () => {
    expect(editOf('cwd', '  tests  ')).toEqual({ value: 'tests' });
    expect(editOf('config', '   ')).toEqual({ value: undefined });
  });

  it('splits an options line into arguments, quotes kept together', () => {
    expect(editOf('runnerOptions', '--suite Unit  "--group=a b"')).toEqual({ value: ['--suite', 'Unit', '--group=a b'] });
    expect(editOf('phpOptions', '')).toEqual({ value: undefined });
  });

  it('refuses an options line with an unclosed quote', () => {
    expect(editOf('runnerOptions', '--group="a b')).toEqual({ reason: 'A quote is not closed.' });
  });

  it('writes the engine only when the setting takes it', () => {
    expect(editOf('coverage.engine', 'pcov')).toEqual({ value: 'pcov' });
    expect(editOf('coverage.engine', 'phpdbg')).toEqual({ reason: 'phpdbg is not one of xdebug, pcov, none.' });
  });

  it('writes a report checkbox as it is, since both reports default to on', () => {
    expect(editOf('reports.html', true)).toEqual({ value: true });
    expect(editOf('reports.junit', false)).toEqual({ value: false });
  });

  it('writes an editor switch as it is (S13 criterion 3)', () => {
    expect(editOf('codeLens.history', false)).toEqual({ value: false });
    expect(editOf('decorations.testFiles', true)).toEqual({ value: true });
  });

  it('refuses a value of the wrong kind', () => {
    expect(editOf('reports.html', 'yes')).toEqual({ reason: 'HTML report takes on or off.' });
    expect(editOf('cwd', true)).toEqual({ reason: 'Working directory takes a text.' });
  });
});

describe('argumentsText', () => {
  it('joins arguments so that splitting them again gives the same list', () => {
    expect(argumentsText(['-q', 'a b', "it's", 'say "hi"'])).toBe(`-q "a b" "it's" 'say "hi"'`);
    expect(editOf('runnerOptions', argumentsText(['-q', 'a b', "it's", 'say "hi"']))).toEqual({ value: ['-q', 'a b', "it's", 'say "hi"'] });
  });
});

describe('browsedValue (criterion 19, «Browse…»)', () => {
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
