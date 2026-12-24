import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  applyTextLog,
  failedText,
  finishedText,
  MutationRun,
  mutationTitle,
  progressText,
  mutationScore,
  parseInfectionLocation,
  statusFromMessage,
} from '../../../src/testo/infection/model';
import { MutationStream } from '../../../src/testo/infection/stream';
import { parseTextLog } from '../../../src/testo/infection/textLog';

// A real `infection --teamcity` stream and `--logger-text --log-verbosity=all` report of Testo's retry plugin, and the
// cases of testo-plugin `TestoMutationStreamTest.kt` and `TestoMutationTextLogTest.kt`.
const STREAM = readFileSync('test/fixtures/infection/retry.teamcity.txt', 'utf8');
const TEXT_LOG = readFileSync('test/fixtures/infection/retry.mutations.log', 'utf8');

/** The fixture stream fed in chunks of [chunk] characters, which cut lines apart. */
function replay(chunk: number, onLine?: (line: string) => void): MutationRun {
  const run = new MutationRun();
  const stream = new MutationStream(run, onLine === undefined ? {} : { onLine });
  for (let at = 0; at < STREAM.length; at += chunk) {
    stream.feed(STREAM.slice(at, at + chunk), 'stdout');
  }
  stream.flush();
  return run;
}

describe('MutationStream (spec S9, criterion 10)', () => {
  it('puts the mutants under their file with their result', () => {
    const run = replay(37);
    expect(run.files).toHaveLength(1);
    const [file] = run.files;
    expect(file?.name).toBe('plugin/retry/src/Interceptor/RetryPolicyRunInterceptor.php');
    expect(file?.path).toBe('/app/plugin/retry/src/Interceptor/RetryPolicyRunInterceptor.php');
    expect(file?.mutants).toHaveLength(19);
    expect(file?.mutants.every((mutant) => mutant.finished)).toBe(true);
    expect(run.score().counts).toEqual({ killed: 16, timedOut: 2, escaped: 1 });
    // What Infection itself printed at the end of this stream: "Covered Code MSI: 94%".
    expect(run.score().coveredMsi).toBe(94);

    const killed = file?.mutants.find((mutant) => mutant.mutator === 'FalseValue');
    expect(killed).toMatchObject({
      mutatorClass: 'Infection\\Mutator\\Boolean\\FalseValue',
      hash: '8ce204542deccf0c3b1e29ad6792a3a0',
      start: 1335,
      end: 1339,
      durationMs: expect.any(Number) as number,
    });
  });

  it('keeps the original and the mutated code of an escaped mutant', () => {
    const escaped = replay(4096).mutants.filter((mutant) => mutant.status === 'escaped');
    expect(escaped).toHaveLength(1);
    expect(escaped[0]?.mutator).toBe('ReturnRemoval');
    expect(escaped[0]?.original).toContain('return $result->withSummary');
    expect(escaped[0]?.mutated).toBeDefined();
    expect(escaped[0]?.mutated).not.toContain('return $result->withSummary');
  });

  it('keeps plain output as the log', () => {
    expect(replay(100).log()).toContain('19 mutations were generated');
  });

  it('hands over every complete line as it was read', () => {
    const lines: string[] = [];
    replay(53, (line) => lines.push(line));
    expect(lines.join('\n')).toBe(STREAM.replace(/\r?\n$/, '').replace(/\r\n/g, '\n'));
  });

  it('counts the announced mutants and reports progress', () => {
    const run = new MutationRun();
    const stream = new MutationStream(run);
    stream.feed("##teamcity[testCount count='7']\n", 'stdout');
    expect(run.expected).toBe(7);
    expect(run.finishedCount()).toBe(0);
  });

  it('updates the run’s own mutants on a rerun, adding none', () => {
    const run = replay(4096);
    const rerun = new MutationStream(run, { rerun: true });
    const name = 'Infection\\Mutator\\Removal\\ReturnRemoval (7fef23dae843ecb8be780d94655a9f77)';
    rerun.feed(`##teamcity[testSuiteStarted name='other.php' nodeId='f1' locationHint='file:///app/other.php']\n`, 'stdout');
    rerun.feed(`##teamcity[testStarted name='${name}' nodeId='n1' parentNodeId='f1']\n`, 'stdout');
    const mutant = run.mutants.find((each) => each.hash === '7fef23dae843ecb8be780d94655a9f77');
    expect(mutant?.status).toBeUndefined();
    expect(mutant).toMatchObject({ previousStatus: 'escaped', finished: false });
    rerun.feed(`##teamcity[testFinished name='${name}' nodeId='n1' duration='12']\n`, 'stdout');
    expect(mutant).toMatchObject({ status: 'killed', previousStatus: 'escaped', finished: true, durationMs: 12 });
    expect(run.files).toHaveLength(1);
    expect(run.mutants).toHaveLength(19);
  });

  it('takes a skipped mutant from testIgnored', () => {
    const run = new MutationRun();
    const stream = new MutationStream(run);
    stream.feed("##teamcity[testSuiteStarted name='a.php' nodeId='f' locationHint='file:///app/a.php']\n", 'stdout');
    stream.feed("##teamcity[testStarted name='M (h1)' nodeId='m' parentNodeId='f' locationHint='infection:///app/a.php::1-2']\n", 'stdout');
    stream.feed("##teamcity[testIgnored name='M (h1)' nodeId='m' message='Mutator: M']\n", 'stdout');
    expect(run.mutants[0]).toMatchObject({ status: 'skipped', finished: true });
  });
});

describe('mutationScore (spec S9, criterion 11)', () => {
  it("follows Infection's metrics, floored", () => {
    const score = mutationScore([
      ...Array<'killed'>(6).fill('killed'),
      'timedOut',
      'escaped',
      'notCovered',
      'notCovered',
      ...Array<'skipped'>(5).fill('skipped'),
    ]);
    expect(score.msi).toBe(70);
    expect(score.coveredMsi).toBe(87);
    expect(mutationScore([]).msi).toBeUndefined();
  });

  it('reads the status off the result line', () => {
    expect(statusFromMessage('Mutator: X\nMutation ID: y\nMutation result: not covered')).toBe('notCovered');
    expect(statusFromMessage('Mutator: X')).toBeUndefined();
  });

  it('reads a location hint', () => {
    expect(parseInfectionLocation('infection://D:\\p\\src\\A.php::1335-1339')).toEqual({ file: 'D:\\p\\src\\A.php', start: 1335, end: 1339 });
    expect(parseInfectionLocation('file:///app/a.php')).toEqual({ file: '/app/a.php' });
    expect(parseInfectionLocation('php_qn://x')).toBeUndefined();
  });
});

describe('finishedText and failedText (spec S9, criteria 11, 12)', () => {
  it('gives the score, Stopped, or a dash before any score', () => {
    const run = replay(4096);
    // No mutant is uncovered, so the MSI is the "Covered Code MSI: 94%" Infection printed.
    expect(finishedText(run, false)).toBe('MSI 94%, 1 escaped of 19 mutants');
    expect(finishedText(run, true)).toBe('Stopped');
    expect(finishedText(new MutationRun(), false)).toBe('MSI –%, 0 escaped of 0 mutants');
  });

  it('names the exit code of a run that mutated nothing', () => {
    expect(failedText(2)).toBe('Infection exited with code 2 before mutating anything.');
    expect(failedText(null)).toBe('Infection exited with code – before mutating anything.');
  });
});

describe('mutationTitle and progressText (spec S9, criteria 10, 11; B:182, B:190-191)', () => {
  it('names the run as the PhpStorm plugin does', () => {
    expect(mutationTitle('All tests')).toBe('Mutation testing: All tests');
  });

  it('counts the finished mutants of all Infection announced, or of all seen when it announced fewer', () => {
    expect(progressText(replay(4096))).toBe('19 of 19 mutants');
    const run = new MutationRun();
    run.expected = 7;
    expect(progressText(run)).toBe('0 of 7 mutants');
    expect(progressText(new MutationRun())).toBe('0 of 0 mutants');
  });
});

describe('parseTextLog (spec S9, criterion 11)', () => {
  const entries = parseTextLog(TEXT_LOG);

  it('has every mutant of every status', () => {
    expect(entries.size).toBe(19);
  });

  it("starts a snippet at the file's line the context above the change begins on", () => {
    const removal = entries.get('7fef23dae843ecb8be780d94655a9f77');
    expect(removal?.firstLine).toBe(77);
    expect(removal?.original.startsWith('                goto run;\n')).toBe(true);
  });

  it('knows the line a mutant replaced and how many', () => {
    const flaky = entries.get('8ce204542deccf0c3b1e29ad6792a3a0');
    expect(flaky?.line).toBe(48);
    expect(flaky?.span).toBe(1);
  });

  it('gives a timed out mutant its code and no output', () => {
    const decrement = entries.get('682c68d627a0fbe870414c3238a36ece');
    expect(decrement?.original).toContain('        --$attempts;\n');
    expect(decrement?.mutated).toContain('        ++$attempts;\n');
    expect(decrement?.original).toContain('$result = $next($info);');
    expect(decrement?.output).toBe('');
  });

  it('ends the diff after its trailing context, blank lines included', () => {
    const flaky = entries.get('8ce204542deccf0c3b1e29ad6792a3a0');
    expect(flaky?.mutated.split('\n').slice(0, -1)).toEqual([
      '    public function runTest(TestInfo $info, callable $next): TestResult',
      '    {',
      '        $attempts = $this->options->maxAttempts;',
      '        $isFlaky = true;',
      '',
      '        # The test still counts as a single test, but the assertions and duration of the discarded',
      '        # attempts are real work — accumulate their summaries (counts stay empty at this point, so',
    ]);
    expect(flaky?.output.startsWith('{\n    "status": "failed",')).toBe(true);
    expect(flaky?.output).toContain('RetryPolicyRunInterceptorTest::noRetryWhenFirstAttemptPasses');
  });

  it('leaks nothing of the next section into the last entry', () => {
    for (const entry of entries.values()) {
      expect(entry.output).not.toContain('mutants:');
      expect(entry.mutated).not.toContain('"status"');
    }
  });

  it('gives each mutant of a run its code, lines and output', () => {
    const run = replay(4096);
    applyTextLog(run, entries);
    const removal = run.mutants.find((mutant) => mutant.hash === '7fef23dae843ecb8be780d94655a9f77');
    expect(removal?.firstLine).toBe(77);
    expect(removal?.lines).toEqual({ first: 80, count: 1 });
    expect(removal?.original?.startsWith('                goto run;\n')).toBe(true);
  });
});
