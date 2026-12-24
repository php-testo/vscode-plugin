import { describe, expect, it } from 'vitest';
import { coverageSettings } from '../../src/coverage/settings';

// The defaults of spec S6, criterion 25 (IDEA's own: K:launch/TestoRunSelection.kt:32-37,99).
const DEFAULTS = { formats: ['cobertura', 'coverage-xml'], level: 'auto', engine: 'xdebug', options: ['--type=!bench'] };

describe('coverageSettings', () => {
  it('uses the defaults for missing values', () => {
    expect(coverageSettings({ formats: undefined, level: undefined, engine: undefined, options: undefined })).toEqual(DEFAULTS);
  });

  it('keeps valid values', () => {
    expect(
      coverageSettings({ formats: ['clover', 'cobertura', 'coverage-xml'], level: 'path', engine: 'pcov', options: ['--type=test', '--no-ansi'] }),
    ).toEqual({ formats: ['clover', 'cobertura', 'coverage-xml'], level: 'path', engine: 'pcov', options: ['--type=test', '--no-ansi'] });
  });

  it('keeps empty lists: no format means a bare --coverage, no option means none', () => {
    expect(coverageSettings({ formats: [], level: 'line', engine: 'none', options: [] })).toEqual({
      formats: [],
      level: 'line',
      engine: 'none',
      options: [],
    });
  });

  it('uses the default for a value outside its type', () => {
    expect(coverageSettings({ formats: 'cobertura', level: 'lines', engine: 'phpdbg', options: '--type=!bench' })).toEqual(DEFAULTS);
    expect(coverageSettings({ formats: null, level: 3, engine: true, options: {} })).toEqual(DEFAULTS);
  });

  it('drops the invalid entries of a list', () => {
    const settings = coverageSettings({ formats: ['clover', 'html', 7, 'clover'], level: 'branch', engine: 'xdebug', options: ['-v', 1, null] });
    expect(settings.formats).toEqual(['clover']);
    expect(settings.options).toEqual(['-v']);
  });

  it('uses the default when a non-empty list keeps no entry', () => {
    const settings = coverageSettings({ formats: ['html'], level: 'auto', engine: 'xdebug', options: [false] });
    expect(settings.formats).toEqual(DEFAULTS.formats);
    expect(settings.options).toEqual(DEFAULTS.options);
  });

  it('keeps a repeated option: Testo reads options in order, and --group a --group b is not --group a b', () => {
    const settings = coverageSettings({ formats: ['cobertura', 'cobertura'], level: 'auto', engine: 'xdebug', options: ['--group', 'a', '--group', 'b'] });
    expect(settings.options).toEqual(['--group', 'a', '--group', 'b']);
    expect(settings.formats).toEqual(['cobertura']);
  });
});
