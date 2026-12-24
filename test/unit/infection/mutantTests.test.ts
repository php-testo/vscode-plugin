import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { killingTests } from '../../../src/testo/infection/mutantTests';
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
