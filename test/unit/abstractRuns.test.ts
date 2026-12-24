import { describe, expect, it } from 'vitest';
import { CopyOutcomes, runTargetsOf, worstOutcome } from '../../src/testo/abstractRuns';

const ABSTRACT = { path: 'tests/Base/AbstractBaseTest.php', symbol: '\\App\\Base\\AbstractBaseTest' };
const IN_ONE = { path: 'tests/Base/OneTest.php', symbol: '\\App\\Base\\OneTest', member: 'inherited' };
const IN_TWO = { path: 'tests/Base/TwoTest.php', symbol: '\\App\\Base\\TwoTest', member: 'inherited' };

describe('runTargetsOf: what Testo runs for a requested item (spec S2, criterion 23)', () => {
  it('runs an ordinary item as itself', () => {
    const method = { path: 'tests/CalcTest.php', symbol: '\\App\\CalcTest', member: 'adds' };
    expect(runTargetsOf(method, undefined, [])).toEqual([method]);
  });

  it('runs an item of an abstract class as its copies in the subclasses, never the abstract file', () => {
    expect(runTargetsOf({ ...ABSTRACT, member: 'inherited' }, [IN_ONE, IN_TWO], [])).toEqual([IN_ONE, IN_TWO]);
  });

  it('runs a file as itself and the copies of the abstract classes it declares', () => {
    const file = { path: ABSTRACT.path };
    expect(runTargetsOf(file, undefined, [[IN_ONE], [IN_TWO]])).toEqual([file, IN_ONE, IN_TWO]);
  });
});

describe('worstOutcome (spec S2, criterion 24)', () => {
  it.each([
    [['passed', 'failed', 'errored'], 'failed'],
    [['passed', 'errored', 'skipped'], 'errored'],
    [['skipped', 'passed'], 'passed'],
    [['skipped'], 'skipped'],
  ] as const)('%j → %s', (outcomes, worst) => {
    expect(worstOutcome(outcomes)).toBe(worst);
  });

  it('gives nothing for no outcome', () => {
    expect(worstOutcome([])).toBeUndefined();
  });
});

describe('CopyOutcomes', () => {
  it('gives each abstract item the worst outcome among the copies that ran', () => {
    const outcomes = new CopyOutcomes(
      new Map([
        ['abstract-class', ['one::inherited', 'two::inherited', 'two::other']],
        ['abstract-method', ['one::inherited', 'two::inherited']],
        ['not-run', ['three::inherited']],
      ]),
    );
    outcomes.record('one::inherited', 'passed');
    outcomes.record('two::inherited', 'skipped');
    outcomes.record('two::other', 'failed');
    outcomes.record('unrelated', 'errored');
    expect(outcomes.worst()).toEqual(
      new Map([
        ['abstract-class', 'failed'],
        ['abstract-method', 'passed'],
      ]),
    );
  });
});
