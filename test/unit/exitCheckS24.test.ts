import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { testId } from '../../src/testo/locationHint';
import { RunReader } from '../../src/testo/runReader';
import { scopeInvocation } from '../../src/testo/runScope';

/** Spec S2, exit check S2.4: a group lens runs the group, recorded from a real Testo run (`test/fixtures/output/s2.4/`). */
const FIXTURE = join(__dirname, '../fixtures/output/s2.4');

describe('exit check S2.4', () => {
  it('starts the recorded command for «Run group arithmetic»', () => {
    expect(scopeInvocation({ kind: 'group', groups: ['arithmetic'] }, { runnerOptions: [] })).toEqual([
      'run',
      '--teamcity',
      '--group',
      'arithmetic',
    ]);
  });

  it('runs only the test of the group, and it passes', () => {
    const reader = new RunReader();
    const lines = readFileSync(join(FIXTURE, 'group-arithmetic.txt'), 'utf8').split(/\r?\n/);
    const tests = new Map<string, string>();
    const outcomes: string[] = [];
    for (const event of lines.flatMap((line) => reader.readLine(line))) {
      if (event.kind === 'started' && event.location !== undefined && event.location.member !== undefined) {
        tests.set(event.nodeId, testId(event.location));
      } else if ((event.kind === 'passed' || event.kind === 'failed' || event.kind === 'skipped') && tests.has(event.nodeId)) {
        outcomes.push(`${event.kind} ${tests.get(event.nodeId) ?? ''}`);
      }
    }
    expect(outcomes).toEqual(['passed /w/tests/CalculatorTest.php::\\Fixture\\Tests\\CalculatorTest::adds']);
  });
});
