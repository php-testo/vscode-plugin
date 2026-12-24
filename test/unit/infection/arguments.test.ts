import { describe, expect, it } from 'vitest';
import { coveredFilter, infectionArguments, MAX_FILTER_LENGTH, pathFilter } from '../../../src/testo/infection/arguments';
import { DEFAULT_INFECTION_SETTINGS, isInfectionThreads, readInfectionSettings } from '../../../src/testo/infection/settings';

// Cases from testo-plugin `src/test/kotlin/com/github/xepozz/testo/infection/TestoInfectionTest.kt`.
const BASE = [
  '--skip-initial-tests',
  '--test-framework=testo',
  '--teamcity',
  '--no-progress',
  '--no-interaction',
  '--ignore-msi-with-no-mutations',
];

describe('infectionArguments (spec S9, criteria 6, 7)', () => {
  it('skips the initial run over the given reports', () => {
    expect(
      infectionArguments({
        coverage: '/app/.idea/testo/staging/run',
        sourceFiles: ['src/A.php', 'src/B.php'],
        htmlReport: '/tmp/report.html',
        textLog: '/tmp/mutations.log',
      }),
    ).toEqual([
      '--coverage=/app/.idea/testo/staging/run',
      ...BASE,
      '--logger-html=/tmp/report.html',
      '--logger-text=/tmp/mutations.log',
      '--log-verbosity=all',
    ]);
  });

  it('filters the covered files only when uncovered code is mutated too', () => {
    const args = infectionArguments({
      coverage: '/c',
      sourceFiles: ['src/A.php', 'src/B.php'],
      settings: { ...DEFAULT_INFECTION_SETTINGS, withUncovered: true },
    });
    expect(args.filter((arg) => arg.startsWith('--with-uncovered') || arg.startsWith('--filter')).sort().reverse()).toEqual([
      '--with-uncovered',
      '--filter=src/A.php,src/B.php',
    ]);
  });

  it('maps the settings onto their flags, the extra options last', () => {
    const settings = {
      scope: 'git-lines',
      gitDiffBase: 'origin/main',
      threads: 'max',
      onlyCoveringTestCases: true,
      withUncovered: true,
      timeoutsAsEscaped: true,
      mutators: '@default,-MethodCallRemoval',
      staticAnalysisTool: 'phpstan',
      options: ['--min-msi=80', '--debug'],
    } as const;
    expect(infectionArguments({ coverage: '/c', sourceFiles: ['src/A.php'], settings })).toEqual([
      '--coverage=/c',
      ...BASE,
      '--git-diff-lines',
      '--git-diff-base=origin/main',
      '--threads=max',
      '--only-covering-test-cases',
      '--with-uncovered',
      '--with-timeouts',
      '--mutators=@default,-MethodCallRemoval',
      '--static-analysis-tool=phpstan',
      '--min-msi=80',
      '--debug',
    ]);
    expect(
      infectionArguments({ coverage: '/c', sourceFiles: ['src/A.php'], settings: { ...DEFAULT_INFECTION_SETTINGS, scope: 'all' } }),
    ).toEqual(['--coverage=/c', ...BASE]);
  });

  it('names one mutant and its file on a rerun, whatever the scope', () => {
    const args = infectionArguments({
      coverage: '/c',
      sourceFiles: ['src/A.php', 'src/B.php'],
      settings: { ...DEFAULT_INFECTION_SETTINGS, scope: 'git-lines' },
      mutant: { id: '7fef23da', file: 'src/A.php' },
    });
    expect(args.filter((arg) => /^--(filter|id|git-diff)/.test(arg))).toEqual(['--filter=src/A.php', '--id=7fef23da']);
  });

  it('filters a narrowed run by its file or folder, whatever the scope', () => {
    const args = infectionArguments({
      coverage: '/c',
      sourceFiles: ['src/A.php'],
      settings: { ...DEFAULT_INFECTION_SETTINGS, scope: 'git-lines' },
      filter: '#/app/src/Sub/#',
    });
    expect(args.filter((arg) => /^--(filter|git-diff)/.test(arg))).toEqual(['--filter=#/app/src/Sub/#']);
  });
});

describe('pathFilter (spec S9, criterion 7)', () => {
  it('names the path under the coverage root and keeps its commas', () => {
    expect(pathFilter('src/Sub/', '/app/')).toBe('#/app/src/Sub/#');
    expect(pathFilter('src/Sub/C.php', 'D:\\p')).toBe('#D\\:/p/src/Sub/C\\.php#');
    expect(pathFilter('src/a,b-c/#1/', undefined)).toBe('#/src/a\\x2Cb\\-c/\\#1/#');
  });
});

describe('coveredFilter (spec S9, criterion 7)', () => {
  it('gives no filter when there are no sources or they pass the limit', () => {
    expect(coveredFilter([])).toBeUndefined();
    expect(coveredFilter(Array.from({ length: 1_000 }, (_, n) => `src/Some/Long/Directory/Name/File${String(n)}.php`))).toBeUndefined();
    expect(MAX_FILTER_LENGTH).toBe(8_000);
  });
});

describe('readInfectionSettings (spec S9, criterion 8)', () => {
  it('reads values of the right type and choice', () => {
    const values: Record<string, unknown> = {
      scope: 'all',
      gitDiffBase: 'main',
      threads: '4',
      onlyCoveringTestCases: true,
      withUncovered: true,
      timeoutsAsEscaped: true,
      mutators: '@default',
      staticAnalysisTool: 'phpstan',
      options: ['--debug'],
    };
    expect(readInfectionSettings((key) => values[key])).toEqual(values);
  });

  it('uses the default of a value outside its type or choices', () => {
    const values: Record<string, unknown> = {
      scope: 'everything',
      gitDiffBase: 1,
      threads: 4,
      onlyCoveringTestCases: 'yes',
      withUncovered: null,
      timeoutsAsEscaped: 1,
      mutators: [],
      staticAnalysisTool: false,
      options: ['--debug', 2],
    };
    expect(readInfectionSettings((key) => values[key])).toEqual({
      scope: 'covered',
      gitDiffBase: '',
      threads: '',
      onlyCoveringTestCases: false,
      withUncovered: false,
      timeoutsAsEscaped: false,
      mutators: '',
      staticAnalysisTool: '',
      options: [],
    });
    expect(readInfectionSettings(() => undefined)).toEqual(DEFAULT_INFECTION_SETTINGS);
  });
});

describe('the threads rule (review 50849e4, 3)', () => {
  it('reads empty, max or a whole number from 1, trimmed, and the default for anything else', () => {
    const threads = (value: unknown): string => readInfectionSettings((key) => (key === 'threads' ? value : undefined)).threads;
    expect([' 4 ', 'max', '', 'auto', '0', '2.5'].map(threads)).toEqual(['4', 'max', '', '', '', '']);
    expect(['4', ' max ', '', '12'].every(isInfectionThreads)).toBe(true);
    expect(['auto', '0', '-1', '1 2'].some(isInfectionThreads)).toBe(false);
  });
});
