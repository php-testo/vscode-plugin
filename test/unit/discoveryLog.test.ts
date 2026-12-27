import { describe, expect, it } from 'vitest';
import { configLines, duplicateLine, errorLine, fileLine, scanLine } from '../../src/discovery/discoveryLog';

describe('discovery log lines', () => {
  it('names the folder, the config file and each suite location with its exclusions and plugins', () => {
    const lines = configLines({
      folder: 'd:/ws',
      runDirectory: 'd:/ws',
      configFile: 'd:/ws/testo.php',
      config: {
        suites: [
          { include: ['d:/ws/tests'], exclude: ['d:/ws/tests/fixtures'], rules: {} },
          {
            include: ['d:/ws/src', 'd:/ws/lib'],
            exclude: [],
            rules: { convention: { caseSuffix: 'Test', testPrefix: 'test', allowPrivate: false }, rectorFixtures: true },
          },
        ],
        workspaceRules: {},
        files: ['d:/ws/testo.php'],
        suiteNames: [],
      },
    });
    expect(lines).toEqual([
      'Folder d:/ws, run directory d:/ws',
      'Config file d:/ws/testo.php',
      'Suite 1: d:/ws/tests, excluding d:/ws/tests/fixtures',
      'Suite 2: d:/ws/src, d:/ws/lib (naming convention, Rector fixtures)',
    ]);
  });

  it('says when there is no config file and when the suites cannot be read statically', () => {
    expect(
      configLines({
        folder: 'd:/ws',
        runDirectory: 'd:/ws/app',
        configFile: undefined,
        config: { suites: [{ include: ['d:/ws/app/tests'], exclude: [], rules: {} }], workspaceRules: {}, files: [], suiteNames: [] },
      }),
    ).toEqual(['Folder d:/ws, run directory d:/ws/app', 'Config file: none', 'Suite 1: d:/ws/app/tests']);
    expect(
      configLines({
        folder: 'd:/ws',
        runDirectory: 'd:/ws',
        configFile: 'd:/ws/testo.php',
        config: { workspaceRules: {}, files: ['d:/ws/testo.php'], suiteNames: [] },
      }),
    ).toEqual([
      'Folder d:/ws, run directory d:/ws',
      'Config file d:/ws/testo.php',
      'Suites: not readable without running PHP; every PHP file of the folder is scanned',
    ]);
  });

  it('gives each scanned file its tests, or why it has none', () => {
    const found = {
      classes: [
        {
          name: 'CalcTest',
          fqn: '\\App\\CalcTest',
          line: 4,
          endLine: 20,
          methods: [
            { name: 'adds', line: 6, endLine: 7, tags: [], kinds: ['test' as const], children: [] },
            { name: 'subtracts', line: 9, endLine: 10, tags: [], kinds: ['test' as const], children: [] },
          ],
        },
      ],
      functions: [{ name: 'medianOf', fqn: '\\App\\medianOf', line: 22, endLine: 23, tags: [], kinds: ['test' as const], children: [] }],
    };
    expect(fileLine('d:/ws/tests/CalcTest.php', found)).toBe(
      'd:/ws/tests/CalcTest.php: 3 tests: \\App\\CalcTest::adds, \\App\\CalcTest::subtracts, \\App\\medianOf',
    );
    expect(fileLine('d:/ws/tests/Empty.php', { classes: [], functions: [] })).toBe('d:/ws/tests/Empty.php: no tests');
    expect(fileLine('d:/ws/bin/tool.php', undefined)).toBe('d:/ws/bin/tool.php: outside every suite location, not scanned for tests');
  });

  it('counts the files of a folder and words an error with its message', () => {
    expect(scanLine('d:/ws', 1)).toBe('d:/ws: 1 PHP file to scan');
    expect(scanLine('d:/ws', 12)).toBe('d:/ws: 12 PHP files to scan');
    expect(errorLine('Cannot read d:/ws/a.php', new Error('EACCES: permission denied'))).toBe(
      'Cannot read d:/ws/a.php: EACCES: permission denied',
    );
    expect(errorLine('Cannot load the PHP parser', 'wasm missing')).toBe('Cannot load the PHP parser: wasm missing');
  });

  it('names both files of a class declared twice and the one discovery follows (spec S2, criterion 26)', () => {
    expect(duplicateLine({ fqn: '\\App\\Twice', first: 'd:/ws/a/Twice.php', other: 'd:/ws/b/Twice.php' })).toBe(
      'Class \\App\\Twice is declared in d:/ws/a/Twice.php and in d:/ws/b/Twice.php; discovery follows d:/ws/a/Twice.php.',
    );
  });
});
