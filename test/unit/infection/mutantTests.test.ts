import { readFileSync } from 'node:fs';
import * as path from 'node:path';
import { describe, expect, it } from 'vitest';
import { CoveringTestIndex, killingTests, sourceCoverageXml } from '../../../src/testo/infection/mutantTests';
import { parseTextLog } from '../../../src/testo/infection/textLog';

// Spec S9 criterion 16, «Killed by»: the expected test is the one `TestoMutationTextLogTest.kt` (IDEA plugin) reads from
// the same Infection text log.
const TEXT = readFileSync('test/fixtures/infection/retry.mutations.log', 'utf8');

describe('killingTests (spec S9, criterion 16)', () => {
  it('names the tests of failures[].test in the JSON result the adapter printed', () => {
    const flaky = parseTextLog(TEXT).get('8ce204542deccf0c3b1e29ad6792a3a0');
    expect(killingTests(flaky?.output)[0]).toEqual({ fqcn: 'Tests\\Retry\\Unit\\RetryPolicyRunInterceptorTest', method: 'noRetryWhenFirstAttemptPasses' });
  });

  it('gives none for output without that JSON', () => {
    expect(killingTests('PHP Fatal error: no JSON here')).toEqual([]);
    expect(killingTests(undefined)).toEqual([]);
    expect(killingTests('{"failures": "no list"}')).toEqual([]);
    expect(killingTests('{"failures": [{"test": "NoMethod"}, {"test": 3}]}')).toEqual([]);
  });

  it('reads the first JSON value and names each test once', () => {
    const output = 'noise {"failures": [{"test": "A\\\\BTest::one"}, {"test": "A\\\\BTest::one"}], "note": "}"} trailing {';
    expect(killingTests(output)).toEqual([{ fqcn: 'A\\BTest', method: 'one' }]);
  });
});

// Covered by (criterion 16, `KI:TestoMutantTests.kt` TestoCoveringTestIndex), off Testo's own coverage-xml of the fixture run.
describe('CoveringTestIndex', () => {
  const index = new CoveringTestIndex('test/fixtures/coverage/testo/coverage-xml');

  it('gives the tests covering the mutated lines of a file named by its interpreter path', () => {
    expect(index.covering('C:\\work\\app\\src\\math.php', { first: 13, count: 1 })).toEqual([{ fqcn: 'Fixture\\Tests\\MathTest', method: 'sumsTwoNumbers' }]);
  });

  it('reads every line a mutant spans, each covering test once', () => {
    // The IDEA plugin's coverage-xml baseline: line 57 is not covered, 58 and 59 are, by the same test.
    const idea = new CoveringTestIndex('test/fixtures/coverage/idea/coverage-xml');
    const file = 'D:/git/testo/testo/plugin/data/src/Internal/DataProviderInterceptor.php';
    const test = { fqcn: 'Tests\\Data\\Unit\\Internal\\DataProviderInterceptorTest', method: 'collectsResultsFromAllProviders' };
    expect(idea.covering(file, { first: 57, count: 1 })).toEqual([]);
    expect(idea.covering(file, { first: 57, count: 2 })).toEqual([test]);
    expect(idea.covering(file, { first: 58, count: 2 })).toEqual([test]);
  });

  it('gives none for lines no test ran, a file outside the coverage, or a missing report', () => {
    expect(index.covering('/work/app/src/math.php', { first: 1, count: 2 })).toEqual([]);
    expect(index.covering('/work/app/src/other.php', { first: 13, count: 1 })).toEqual([]);
    expect(new CoveringTestIndex('test/fixtures/no-such-folder').covering('/work/app/src/math.php', { first: 13, count: 1 })).toEqual([]);
  });
});

describe('sourceCoverageXml', () => {
  it('is the coverage-xml of the process a mutation run belongs to: runs/<id>/p<N>/infection/<ms> → runs/<id>/p<N>/coverage-xml', () => {
    expect(sourceCoverageXml(path.join('/s', 'runs', '17', 'p1', 'infection', '1700'))).toBe(path.join('/s', 'runs', '17', 'p1', 'coverage-xml'));
  });
});
