import * as path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  buildInvocations,
  filterOf,
  htmlNeedsNewerTesto,
  processArguments,
  reportArguments,
  SELECTOR_BUDGET,
  testTypeOf,
  type CommandOptions,
  type ReportPlan,
} from '../../src/testo/commandLine';

// testo-plugin testData/baseline/command-run.txt: `run -q -n --teamcity` with the default runner options.
const OPTIONS: CommandOptions = { runnerOptions: ['-q', '-n', '--teamcity'] };
const BASE = ['run', '-q', '-n', '--teamcity'];

describe('buildInvocations', () => {
  it('runs everything with no targets', () => {
    expect(buildInvocations(undefined, 'd:/p', OPTIONS)).toEqual({ argumentLists: [BASE], targetLists: [[]], processes: [{ leading: BASE, selectors: [] }], outside: [] });
  });

  it('narrows to files by relative path', () => {
    const result = buildInvocations([{ path: 'd:/p/tests/ATest.php' }, { path: 'd:/p/tests/B.php' }], 'D:\\p', OPTIONS);
    expect(result.argumentLists).toEqual([[...BASE, '--path', 'tests/ATest.php', '--path', 'tests/B.php']]);
  });

  it('narrows to classes, methods and functions by path and filter', () => {
    const result = buildInvocations(
      [
        { path: '/p/tests/ATest.php', symbol: '\\Tests\\ATest', member: 'adds' },
        { path: '/p/tests/ATest.php', symbol: '\\Tests\\ATest', member: 'subtracts' },
        { path: '/p/tests/f.php', symbol: '\\Tests\\sum' },
      ],
      '/p',
      OPTIONS,
    );
    expect(result.argumentLists).toEqual([
      [
        ...BASE,
        '--path',
        'tests/ATest.php',
        '--path',
        'tests/f.php',
        '--filter',
        'Tests\\ATest::adds',
        '--filter',
        'Tests\\ATest::subtracts',
        '--filter',
        'Tests\\sum',
      ],
    ]);
  });

  it('runs whole files apart from filtered targets, so a filter never narrows a whole file', () => {
    const result = buildInvocations([{ path: '/p/a.php' }, { path: '/p/b.php', symbol: '\\B' }], '/p', OPTIONS);
    expect(result.argumentLists).toEqual([
      [...BASE, '--path', 'a.php'],
      [...BASE, '--path', 'b.php', '--filter', 'B'],
    ]);
  });

  it('splits many targets into several processes, each command line under the budget', () => {
    const files = Array.from({ length: 1000 }, (_, i) => ({ path: `/p/tests/Feature/Billing/Invoices/Invoice${String(i)}Test.php` }));
    const methods = Array.from({ length: 300 }, (_, i) => ({
      path: `/p/tests/Unit/Calculator${String(i % 7)}Test.php`,
      symbol: `\\Tests\\Unit\\Calculator${String(i % 7)}Test`,
      member: `addsTwoNumbersCase${String(i)}`,
    }));
    const lists = buildInvocations([...files, ...methods], '/p', OPTIONS).argumentLists;

    expect(lists.length).toBeGreaterThan(2);
    for (const list of lists) {
      expect(list.slice(0, BASE.length)).toEqual(BASE);
      expect(list.slice(BASE.length).join(' ').length).toBeLessThanOrEqual(SELECTOR_BUDGET);
    }
    const valuesOf = (flag: string, list: readonly string[]) => list.flatMap((arg, i) => (list[i - 1] === flag ? [arg] : []));
    const wholePaths = lists.filter((list) => !list.includes('--filter')).flatMap((list) => valuesOf('--path', list));
    expect(wholePaths.sort()).toEqual(files.map((file) => file.path.slice('/p/'.length)).sort());
    const filters = lists.flatMap((list) => valuesOf('--filter', list));
    expect(filters.sort()).toEqual(methods.map((method) => filterOf(method)).sort());
  });

  // S2 criterion 17: Testo keeps one data pointer per method, so a second filter on it would replace the first.
  it('runs two data sets of one method in two processes', () => {
    const result = buildInvocations(
      [
        { path: '/p/tests/CalcTest.php', symbol: '\\App\\CalcTest', member: 'median', coordinates: '0:0', kind: 'test' },
        { path: '/p/tests/CalcTest.php', symbol: '\\App\\CalcTest', member: 'median', coordinates: '0:1', kind: 'test' },
        { path: '/p/tests/CalcTest.php', symbol: '\\App\\CalcTest', member: 'adds' },
      ],
      '/p',
      OPTIONS,
    );
    expect(result.argumentLists).toEqual([
      [...BASE, '--type', 'test', '--path', 'tests/CalcTest.php', '--filter', 'App\\CalcTest::median:0:0'],
      [...BASE, '--type', 'test', '--path', 'tests/CalcTest.php', '--filter', 'App\\CalcTest::median:0:1'],
      [...BASE, '--path', 'tests/CalcTest.php', '--filter', 'App\\CalcTest::adds'],
    ]);
  });

  // S2 criterion 17: data sets of different methods share one process.
  it('runs data sets of different methods and functions together', () => {
    const result = buildInvocations(
      [
        { path: '/p/tests/CalcTest.php', symbol: '\\App\\CalcTest', member: 'median', coordinates: '0:1', kind: 'test' },
        { path: '/p/tests/CalcTest.php', symbol: '\\App\\CalcTest', member: 'median', coordinates: '1' },
        { path: '/p/tests/functions.php', symbol: '\\App\\medianOf', coordinates: '0:0', kind: 'test' },
      ],
      '/p',
      OPTIONS,
    );
    expect(result.argumentLists).toEqual([
      [
        ...BASE,
        '--type',
        'test',
        '--path',
        'tests/CalcTest.php',
        '--path',
        'tests/functions.php',
        '--filter',
        'App\\CalcTest::median:0:1',
        '--filter',
        'App\\medianOf:0:0',
      ],
      [...BASE, '--type', 'test', '--path', 'tests/CalcTest.php', '--filter', 'App\\CalcTest::median:1'],
    ]);
  });

  // S2 criteria 17, 18: a class filter selects every case whatever its type; its bench child selects only the bench.
  it('runs a class with no type and its bench child with --type bench', () => {
    const result = buildInvocations(
      [
        { path: '/p/tests/CalcTest.php', symbol: '\\App\\CalcTest' },
        { path: '/p/tests/CaseTest.php', symbol: '\\App\\CaseTest', member: 'benchIt', kind: 'bench' },
        { path: '/p/tests/CalcTest.php', symbol: '\\App\\CalcTest', member: 'inlineSum', coordinates: '0:0', kind: 'inline' },
      ],
      '/p',
      OPTIONS,
    );
    expect(result.argumentLists).toEqual([
      [...BASE, '--path', 'tests/CalcTest.php', '--filter', 'App\\CalcTest'],
      [...BASE, '--type', 'bench', '--path', 'tests/CaseTest.php', '--filter', 'App\\CaseTest::benchIt'],
      [...BASE, '--type', 'inline', '--path', 'tests/CalcTest.php', '--filter', 'App\\CalcTest::inlineSum:0:0'],
    ]);
  });


  // S2 criterion 18: a #[TestRectorFixtures] class runs its fixtures, which are of type rector-fixture.
  it('runs a Rector case with --type rector-fixture', () => {
    const result = buildInvocations(
      [{ path: '/p/tests/Rector/SomeRector.php', symbol: '\\App\\Rector\\SomeRector', runType: 'rector-fixture' }],
      '/p',
      OPTIONS,
    );
    expect(result.argumentLists).toEqual([
      [...BASE, '--type', 'rector-fixture', '--path', 'tests/Rector/SomeRector.php', '--filter', 'App\\Rector\\SomeRector'],
    ]);
  });

  it('passes the configuration file', () => {
    expect(buildInvocations(undefined, '/p', { ...OPTIONS, config: '/p/conf/testo.php' }).argumentLists).toEqual([
      [...BASE, '--config', '/p/conf/testo.php'],
    ]);
  });

  it('always asks for TeamCity output, whatever the runner options say', () => {
    expect(buildInvocations(undefined, '/p', { runnerOptions: ['--no-ansi'] }).argumentLists).toEqual([
      ['run', '--no-ansi', '--teamcity'],
    ]);
  });

  it('reports targets outside the working directory instead of running everything', () => {
    const result = buildInvocations([{ path: '/elsewhere/a.php' }], '/p', OPTIONS);
    expect(result).toEqual({ argumentLists: [], targetLists: [], processes: [], outside: ['/elsewhere/a.php'] });
  });

  it('sends no path for a target that is the working directory itself', () => {
    expect(buildInvocations([{ path: '/p' }], '/p/', OPTIONS).argumentLists).toEqual([BASE]);
  });

  it('runs the working directory once, however many other files are targeted with it', () => {
    const files = Array.from({ length: 1000 }, (_, i) => ({ path: `/p/tests/Feature/Billing/Invoices/Invoice${String(i)}Test.php` }));
    expect(buildInvocations([...files, { path: '/p' }], '/p', OPTIONS).argumentLists).toEqual([BASE]);
  });

  it('runs an abstract test as one --path and one --filter per subclass (spec S2, criterion 23)', () => {
    // The command recorded in test/fixtures/output/s2.3/README.md.
    const copies = ['OneTest', 'TwoTest'].map((name) => ({
      path: `/w/tests/Base/${name}.php`,
      symbol: `\\Fixture\\Tests\\Base\\${name}`,
      member: 'inherited',
    }));
    expect(buildInvocations(copies, '/w', { runnerOptions: ['--teamcity'] }).argumentLists).toEqual([
      'run --teamcity --path tests/Base/OneTest.php --path tests/Base/TwoTest.php --filter Fixture\\Tests\\Base\\OneTest::inherited --filter Fixture\\Tests\\Base\\TwoTest::inherited'.split(
        ' ',
      ),
    ]);
  });
});

// S6 criterion 4 needs the targets of each process.
describe('buildInvocations targetLists', () => {
  it('lists the targets of each process beside its arguments', () => {
    const calc = { path: '/p/tests/CalcTest.php', symbol: '\\App\\CalcTest' };
    const bench = { path: '/p/tests/CaseTest.php', symbol: '\\App\\CaseTest', member: 'benchIt', kind: 'bench' };
    const file = { path: '/p/tests/FileTest.php' };
    const result = buildInvocations([calc, bench, file, { path: '/elsewhere/a.php' }], '/p', OPTIONS);
    expect(result.argumentLists).toHaveLength(3);
    expect(result.targetLists).toEqual([[file], [calc], [bench]]);
    expect(buildInvocations(undefined, '/p', OPTIONS).targetLists).toEqual([[]]);
  });

  it('lists the working directory as the target of the process that runs it whole', () => {
    expect(buildInvocations([{ path: '/p/tests/A.php' }, { path: '/p' }], '/p', OPTIONS).targetLists).toEqual([[{ path: '/p' }]]);
  });
});

// S2 criterion 18: the type comes from the item's kind alone.
describe('testTypeOf', () => {
  it('takes the kind, test for a provider child, none for the rest', () => {
    expect(testTypeOf({ path: '/p/a.php', symbol: '\\A', member: 'm', coordinates: '0:1', kind: 'test' })).toBe('test');
    expect(testTypeOf({ path: '/p/a.php', symbol: '\\A', member: 'm', coordinates: '1' })).toBe('test');
    expect(testTypeOf({ path: '/p/a.php', symbol: '\\A', member: 'm', kind: 'inline' })).toBe('inline');
    expect(testTypeOf({ path: '/p/a.php', symbol: '\\A', member: 'm', coordinates: '0:0', kind: 'bench' })).toBe('bench');
    expect(testTypeOf({ path: '/p/a.php', symbol: '\\A', member: 'm' })).toBeUndefined();
    expect(testTypeOf({ path: '/p/a.php', symbol: '\\A' })).toBeUndefined();
    expect(testTypeOf({ path: '/p/a.php' })).toBeUndefined();
  });
});

describe('filterOf', () => {
  it('drops the leading backslash and joins the method', () => {
    expect(filterOf({ path: '/p/a.php', symbol: '\\Ns\\A', member: 'm' })).toBe('Ns\\A::m');
    expect(filterOf({ path: '/p/a.php' })).toBeUndefined();
  });

  // S2 criterion 17: the hint tail with its coordinates, only the @kind dropped (IDEA run-contexts.txt: median:0, median:0:1).
  it('keeps the coordinates and drops the kind', () => {
    expect(filterOf({ path: '/p/a.php', symbol: '\\App\\CalcTest', member: 'median', coordinates: '0' })).toBe('App\\CalcTest::median:0');
    expect(filterOf({ path: '/p/a.php', symbol: '\\App\\CalcTest', member: 'median', coordinates: '0:1', kind: 'test' })).toBe(
      'App\\CalcTest::median:0:1',
    );
    expect(filterOf({ path: '/p/f.php', symbol: '\\App\\medianOf', coordinates: '0:0' })).toBe('App\\medianOf:0:0');
  });
});

describe('reportArguments (S5 criteria 1–4)', () => {
  const FOLDER = path.join('storage', 'runs', 'r1', 'p2');
  const BOTH: ReportPlan = { html: true, junit: true, testoVersion: '0.10.63' };

  it('writes both reports into the process folder of the run, p<N> for process N', () => {
    expect(reportArguments(['-q'], BOTH, FOLDER)).toEqual([
      `--log-html=${path.join(FOLDER, 'report.html')}`,
      `--log-junit=${path.join(FOLDER, 'junit.xml')}`,
    ]);
  });

  it('joins a container folder with forward slashes on any host (S10 criterion 18)', () => {
    expect(reportArguments([], BOTH, '/app/.testo-staging/r1/p2')).toEqual([
      '--log-html=/app/.testo-staging/r1/p2/report.html',
      '--log-junit=/app/.testo-staging/r1/p2/junit.xml',
    ]);
  });

  it('leaves out a report whose setting is off', () => {
    expect(reportArguments([], { ...BOTH, html: false }, FOLDER)).toEqual([`--log-junit=${path.join(FOLDER, 'junit.xml')}`]);
    expect(reportArguments([], { ...BOTH, junit: false }, FOLDER)).toEqual([`--log-html=${path.join(FOLDER, 'report.html')}`]);
  });

  it('adds no flag the user passed, bare or with a value', () => {
    expect(reportArguments(['--log-html=x'], BOTH, FOLDER)).toEqual([`--log-junit=${path.join(FOLDER, 'junit.xml')}`]);
    expect(reportArguments(['--log-html', '--log-junit=j.xml'], BOTH, FOLDER)).toEqual([]);
  });

  it('adds no --log-html for Testo 0.10.40 or an unknown version, and says so', () => {
    for (const testoVersion of ['0.10.40', undefined]) {
      const plan: ReportPlan = testoVersion === undefined ? { html: true, junit: true } : { html: true, junit: true, testoVersion };
      expect(reportArguments([], plan, FOLDER)).toEqual([`--log-junit=${path.join(FOLDER, 'junit.xml')}`]);
      expect(htmlNeedsNewerTesto([], plan)).toBe(true);
    }
  });

  it('says nothing of the version with the HTML report off, a user flag, or Testo 0.10.41', () => {
    expect(htmlNeedsNewerTesto([], { html: false, junit: true })).toBe(false);
    expect(htmlNeedsNewerTesto(['--log-html=x'], { html: true, junit: true })).toBe(false);
    expect(htmlNeedsNewerTesto([], { html: true, junit: true, testoVersion: '0.10.41' })).toBe(false);
  });
});

describe('processArguments (S11 criterion 8)', () => {
  it('puts runner options, coverage, --type, --suite, --group, reports, --config and selectors in this order', () => {
    // BL:command-run.txt «suites and type» and «configuration file from framework settings», with S6 coverage added.
    expect(
      processArguments({
        leading: BASE,
        coverage: ['--coverage-clover=/r/p0/clover.xml', '--type=!bench'],
        types: ['bench'],
        filter: ['--suite', 'Unit', '--suite', 'My Suite', '--group', '!slow'],
        reports: ['--log-junit=/r/p0/junit.xml'],
        config: '/w/testo.php',
        selectors: ['--path', 'tests/CalcTest.php'],
      }),
    ).toEqual([
      ...BASE,
      '--coverage-clover=/r/p0/clover.xml',
      '--type=!bench',
      '--type',
      'bench',
      '--suite',
      'Unit',
      '--suite',
      'My Suite',
      '--group',
      '!slow',
      '--log-junit=/r/p0/junit.xml',
      '--config',
      '/w/testo.php',
      '--path',
      'tests/CalcTest.php',
    ]);
  });

  it('gives buildInvocations the parts of each process, which put together are its argument list', () => {
    const result = buildInvocations([{ path: '/p/tests/CalcBench.php', symbol: '\\CalcBench', member: 'sum', kind: 'bench' }], '/p', {
      ...OPTIONS,
      config: '/p/testo.php',
    });
    expect(result.processes).toEqual([
      { leading: BASE, types: ['bench'], config: '/p/testo.php', selectors: ['--path', 'tests/CalcBench.php', '--filter', 'CalcBench::sum'] },
    ]);
    expect(result.argumentLists).toEqual(result.processes.map(processArguments));
    expect(result.argumentLists[0]).toEqual([...BASE, '--type', 'bench', '--config', '/p/testo.php', '--path', 'tests/CalcBench.php', '--filter', 'CalcBench::sum']);
  });
});
