import { describe, expect, it } from 'vitest';
import { failureLine, RunReader, stackFrames, type RunEvent } from '../../src/testo/runReader';

// Lines of a real `testo run -q -n --teamcity` on test/fixtures/workspace, the project path shortened to /w.
const RUN = `Testo v0.10.62
##teamcity[testCount count='6']
##teamcity[testSuiteStarted name='Unit' testSuite='Unit' nodeId='1' parentNodeId='0']
##teamcity[testSuiteStarted name='CalculatorTest |[test|]' locationHint='php_qn:///w/tests/CalculatorTest.php::\\Fixture\\Tests\\CalculatorTest' testSuite='Unit' testType='test' nodeId='2' parentNodeId='1']
##teamcity[testStarted name='adds' locationHint='php_qn:///w/tests/CalculatorTest.php::\\Fixture\\Tests\\CalculatorTest::adds' testSuite='Unit' testType='test' nodeId='3' parentNodeId='2' flowId='3']
##teamcity[testStdOut name='adds' out='Assertion history:|n  ✓ ok' channel='assert-history' level='info' nodeId='3' parentNodeId='2' flowId='3']
##teamcity[testFinished name='adds' duration='8' assertions='1' status='passed' nodeId='3' parentNodeId='2' flowId='3']
##teamcity[testStarted name='failsOnPurpose' locationHint='php_qn:///w/tests/CalculatorTest.php::\\Fixture\\Tests\\CalculatorTest::failsOnPurpose' testSuite='Unit' testType='test' nodeId='4' parentNodeId='2' flowId='4']
##teamcity[testFailed name='failsOnPurpose' message='Failed assertion that \`4\` is the same as \`5\`: expected \`5\`, got \`4\`.' details='Testo\\Assert\\State\\Assertion\\ComparisonFailure: Failed|nFile: /w/vendor/testo/assert/Assert.php:57|n|nStack trace:|n#0 /w/tests/CalculatorTest.php(22): Testo\\Assert::same()|n#1 |[internal function|]: x' nodeId='4' parentNodeId='2' flowId='4']
##teamcity[testFinished name='failsOnPurpose' duration='84' status='failed' nodeId='4' parentNodeId='2' flowId='4']
##teamcity[testStarted name='skipped' locationHint='php_qn:///w/tests/CalculatorTest.php::\\Fixture\\Tests\\CalculatorTest::skipped' testSuite='Unit' testType='test' nodeId='5' parentNodeId='2' flowId='5']
##teamcity[testIgnored name='skipped' message='skipped via #|[Skip|] ==> not ready yet' nodeId='5' parentNodeId='2' flowId='5']
##teamcity[testFinished name='skipped' duration='0' status='skipped' nodeId='5' parentNodeId='2' flowId='5']
##teamcity[testSuiteFinished name='CalculatorTest |[test|]' status='failed' nodeId='2' parentNodeId='1']
##teamcity[testSuiteStarted name='math.php |[inline|]' locationHint='file:///w/src/math.php' testSuite='Sources' testType='inline' nodeId='9' parentNodeId='8']
##teamcity[testSuiteStarted name='sum' locationHint='php_qn:///w/src/math.php::\\Fixture\\sum' testSuite='Sources' testType='inline' nodeId='10' parentNodeId='9' flowId='10']
##teamcity[testStarted name='Dataset #0 |[0|]' locationHint='php_qn:///w/src/math.php::\\Fixture\\sum:0:0' testSuite='Sources' testType='inline' nodeId='11' parentNodeId='10' flowId='10']
##teamcity[testFinished name='Dataset #0 |[0|]' duration='0' assertions='1' status='passed' nodeId='11' parentNodeId='10' flowId='10']`;

function readAll(text: string): RunEvent[] {
  const reader = new RunReader();
  return text.split('\n').flatMap((line) => reader.readLine(line));
}

describe('RunReader', () => {
  const events = readAll(RUN);

  it('reports each started test and suite with its location', () => {
    const started = events.filter((event) => event.kind === 'started');
    expect(started.map((event) => [event.name, event.isSuite, event.location])).toEqual([
      ['Unit', true, undefined],
      ['CalculatorTest [test]', true, { path: '/w/tests/CalculatorTest.php', symbol: '\\Fixture\\Tests\\CalculatorTest' }],
      ['adds', false, { path: '/w/tests/CalculatorTest.php', symbol: '\\Fixture\\Tests\\CalculatorTest', member: 'adds' }],
      [
        'failsOnPurpose',
        false,
        { path: '/w/tests/CalculatorTest.php', symbol: '\\Fixture\\Tests\\CalculatorTest', member: 'failsOnPurpose' },
      ],
      ['skipped', false, { path: '/w/tests/CalculatorTest.php', symbol: '\\Fixture\\Tests\\CalculatorTest', member: 'skipped' }],
      ['math.php [inline]', true, { path: '/w/src/math.php' }],
      ['sum', true, { path: '/w/src/math.php', symbol: '\\Fixture\\sum' }],
      ['Dataset #0 [0]', false, { path: '/w/src/math.php', symbol: '\\Fixture\\sum', coordinates: '0:0' }],
    ]);
  });

  // S2 criterion 13: the result lands on the item of its kind; a suite of the run states no type.
  it('reports the test type of each started node', () => {
    const started = events.filter((event) => event.kind === 'started');
    expect(started.map((event) => [event.name, event.testType])).toEqual([
      ['Unit', undefined],
      ['CalculatorTest [test]', 'test'],
      ['adds', 'test'],
      ['failsOnPurpose', 'test'],
      ['skipped', 'test'],
      ['math.php [inline]', 'inline'],
      ['sum', 'inline'],
      ['Dataset #0 [0]', 'inline'],
    ]);
  });

  it('reports the outcome of each test once, when it finishes', () => {
    const outcomes = events.filter((event) => event.kind !== 'started' && event.kind !== 'output');
    expect(outcomes).toEqual([
      { kind: 'passed', nodeId: '3', duration: 8 },
      {
        kind: 'failed',
        nodeId: '4',
        duration: 84,
        message: 'Failed assertion that `4` is the same as `5`: expected `5`, got `4`.',
        details:
          'Testo\\Assert\\State\\Assertion\\ComparisonFailure: Failed\nFile: /w/vendor/testo/assert/Assert.php:57\n\nStack trace:\n#0 /w/tests/CalculatorTest.php(22): Testo\\Assert::same()\n#1 [internal function]: x',
        status: 'failed',
      },
      { kind: 'skipped', nodeId: '5', message: 'skipped via #[Skip] ==> not ready yet' },
      { kind: 'passed', nodeId: '11', duration: 0 },
    ]);
  });

  it('passes test output through', () => {
    expect(events.filter((event) => event.kind === 'output')).toEqual([
      { kind: 'output', nodeId: '3', text: 'Assertion history:\n  ✓ ok' },
    ]);
  });

  it('treats risky and flaky tests as passed and errors and aborts as failed', () => {
    const run = (status: string) =>
      readAll(
        `##teamcity[testStarted name='t' nodeId='1' parentNodeId='0']\n##teamcity[testFinished name='t' status='${status}' nodeId='1']`,
      ).at(-1)?.kind;
    expect(['risky', 'flaky', 'passed', 'error', 'aborted', 'failed', 'skipped', 'cancelled'].map(run)).toEqual([
      'passed',
      'passed',
      'passed',
      'failed',
      'failed',
      'failed',
      'skipped',
      'skipped',
    ]);
  });

  it('names a Testo status the Test Explorer has no state for', () => {
    const passed = readAll("##teamcity[testFinished name='t' status='flaky' nodeId='1']");
    expect(passed).toEqual([{ kind: 'passed', nodeId: '1', note: 'flaky' }]);
    const plain = readAll("##teamcity[testFinished name='t' status='passed' nodeId='1']");
    expect(plain).toEqual([{ kind: 'passed', nodeId: '1' }]);
  });

  it('carries the PHPDoc summary of a test', () => {
    const started = readAll("##teamcity[testStarted name='t' metainfo='Adds two numbers.' nodeId='1' parentNodeId='0']");
    expect(started[0]).toMatchObject({ kind: 'started', summary: 'Adds two numbers.' });
  });

  it('reports a problem of the run once per identity', () => {
    const problems = readAll(
      [
        "##teamcity[buildProblem description='No tests found' identity='testo.noTests']",
        "##teamcity[buildProblem description='No tests found' identity='testo.noTests']",
        "##teamcity[buildProblem description='Other']",
      ].join('\n'),
    );
    expect(problems).toEqual([
      { kind: 'problem', description: 'No tests found' },
      { kind: 'problem', description: 'Other' },
    ]);
  });

  it('reports a problem without an identity once per description', () => {
    const problems = readAll(
      [
        "##teamcity[buildProblem description='Config missing' identity='']",
        "##teamcity[buildProblem description='Wrong PHP' identity='']",
        "##teamcity[buildProblem description='Disk full']",
        "##teamcity[buildProblem description='Disk full']",
        "##teamcity[buildProblem description='Config missing' identity='testo.config']",
      ].join('\n'),
    );
    expect(problems).toEqual([
      { kind: 'problem', description: 'Config missing' },
      { kind: 'problem', description: 'Wrong PHP' },
      { kind: 'problem', description: 'Disk full' },
      { kind: 'problem', description: 'Config missing' },
    ]);
  });

  it('stops at test output without a node id, once', () => {
    const events = readAll(
      [
        "##teamcity[testStdOut name='t' out='hello']",
        "##teamcity[testStdErr name='t' out='oops']",
        "##teamcity[testStarted name='t' nodeId='1' parentNodeId='0']",
      ].join('\n'),
    );
    expect(events).toEqual([{ kind: 'tooOld' }]);
  });

  it('stops at the first test message without a node id and names the Testo version', () => {
    const events = readAll(
      [
        'Testo v0.10.30',
        "##teamcity[testSuiteStarted name='Unit' locationHint='php_qn:///w/a.php']",
        "##teamcity[testStarted name='t' nodeId='1' parentNodeId='0']",
      ].join('\n'),
    );
    expect(events).toEqual([{ kind: 'tooOld', version: '0.10.30' }]);
  });
});

describe('RunReader.version', () => {
  it('reads the version off the banner, colour escapes and all', () => {
    const reader = new RunReader();
    reader.readLine('\u001b[1mTesto\u001b[0m\u001b[2m v0.10.62\u001b[0m');
    expect(reader.version).toBe('0.10.62');
  });

  it('falls back to the closing message when a test has no status', () => {
    const failed = readAll(
      "##teamcity[testFailed name='t' message='boom' nodeId='1']\n##teamcity[testFinished name='t' nodeId='1']",
    );
    expect(failed).toEqual([{ kind: 'failed', nodeId: '1', message: 'boom', status: 'failed' }]);
  });

  it('keeps expected and actual of a comparison failure', () => {
    const failed = readAll(
      "##teamcity[testFailed name='t' message='m' type='comparisonFailure' expected='5' actual='4' nodeId='1']\n##teamcity[testFinished name='t' status='failed' nodeId='1']",
    );
    expect(failed[0]).toMatchObject({ expected: '5', actual: '4' });
  });
});

describe('stackFrames', () => {
  it('reads each frame with its file and zero-based line', () => {
    const details = 'X: m\n\nStack trace:\n#0 /w/tests/A.php(22): Testo\\Assert::same()\n#1 [internal function]: A->t()\n#2 {main}';
    expect(stackFrames(details)).toEqual([
      { label: 'Testo\\Assert::same()', path: '/w/tests/A.php', line: 21 },
      { label: 'A->t()' },
      { label: '{main}' },
    ]);
  });
});

describe('failureLine', () => {
  const details = 'X: m\nFile: /w/vendor/a.php:57\n\nStack trace:\n#0 /w/tests/A.php(22): f()\n#1 D:\\w\\tests\\B.php(7): g()';

  it('finds the zero-based line of the first frame in the test file', () => {
    expect(failureLine(details, '/w/tests/A.php')).toBe(21);
    expect(failureLine(details, 'd:/w/tests/B.php')).toBe(6);
  });

  it('gives undefined when no frame is in the file', () => {
    expect(failureLine(details, '/w/tests/C.php')).toBeUndefined();
  });
});

describe('RunReader testoReport (S5 criterion 6)', () => {
  // Testo 0.10.63 on test/fixtures/workspace, `run --teamcity --log-junit=<abs> --log-html=runtime/rep2`.
  const JUNIT = "##teamcity[testoReport format='junit' path='C:/scratch/rep/p0/junit.xml' name='JUnit report']";
  const HTML =
    "##teamcity[testoReport format='html' path='D:/project/runtime/rep2/index.html' name='HTML report' relativePath='runtime/rep2/index.html']";

  it('reads a report announced outside the working directory, with no relativePath', () => {
    expect(new RunReader().readLine(JUNIT)).toEqual([{ kind: 'report', format: 'junit', path: 'C:/scratch/rep/p0/junit.xml', name: 'JUnit report' }]);
  });

  it('reads the relativePath of a report under the working directory', () => {
    expect(new RunReader().readLine(HTML)).toEqual([
      { kind: 'report', format: 'html', path: 'D:/project/runtime/rep2/index.html', name: 'HTML report', relativePath: 'runtime/rep2/index.html' },
    ]);
  });

  it('names a report with no name «Report», and skips one with no path', () => {
    expect(new RunReader().readLine("##teamcity[testoReport format='html' path='/p/r.html']")).toEqual([
      { kind: 'report', format: 'html', path: '/p/r.html', name: 'Report' },
    ]);
    expect(new RunReader().readLine("##teamcity[testoReport format='html' name='HTML report']")).toEqual([]);
  });
});

describe('paths from a container (S10 criterion 15)', () => {
  const toHost = (file: string): string => (file.startsWith('/app/') ? `D:\\git\\project\\${file.slice(5).replace(/\//g, '\\')}` : file);

  it('maps a test location to the host before it becomes a location', () => {
    const reader = new RunReader(toHost);
    const [started] = reader.readLine(
      "##teamcity[testStarted name='t' locationHint='php_qn:///app/tests/ATest.php::\\A\\ATest::t' nodeId='4' parentNodeId='3']",
    );
    expect(started).toMatchObject({ location: { path: 'd:/git/project/tests/ATest.php', symbol: '\\A\\ATest', member: 't' } });
    const [file] = reader.readLine("##teamcity[testSuiteStarted name='f' locationHint='file:///app/tests/f.php' nodeId='5' parentNodeId='0']");
    expect(file).toMatchObject({ location: { path: 'd:/git/project/tests/f.php' } });
  });

  it('maps the file of each stack frame and leaves the rest', () => {
    const details = 'X: m\nFile: /app/tests/A.php:22\n\nStack trace:\n#0 /app/tests/A.php(22): f()\n#1 /usr/lib/x.php(3): g()';
    expect(stackFrames(details, toHost)).toEqual([
      { label: 'f()', path: 'D:\\git\\project\\tests\\A.php', line: 21 },
      { label: 'g()', path: '/usr/lib/x.php', line: 2 },
    ]);
    expect(failureLine(details, 'd:/git/project/tests/A.php', toHost)).toBe(21);
  });
});
