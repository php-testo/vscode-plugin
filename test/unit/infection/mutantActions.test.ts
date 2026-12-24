import { describe, expect, it } from 'vitest';
import { mutationIds, testsMenu } from '../../../src/testo/infection/mutantActions';
import type { Mutant } from '../../../src/testo/infection/model';
import type { MutantTest } from '../../../src/testo/infection/viewText';

// Spec S9 criterion 22. The texts are IDEA's `B:216-219`; the order is `KI:TestoMutationActions.kt:338-352`.

const killer: MutantTest = { fqcn: 'Tests\\Unit\\PolicyTest', method: 'retries' };
const coverer: MutantTest = { fqcn: 'Tests\\Unit\\PolicyTest', method: 'stops' };
const outsider: MutantTest = { fqcn: 'Vendor\\OtherTest', method: 'gone' };

/** Test Explorer as a map of `Class::method` to an item name; a test missing from it has no item. */
const explorer = new Map([
  ['Tests\\Unit\\PolicyTest::retries', 'item retries'],
  ['Tests\\Unit\\PolicyTest::stops', 'item stops'],
]);
const itemOf = (test: MutantTest): string | undefined => explorer.get(`${test.fqcn}::${test.method}`);

describe('testsMenu (spec S9, criterion 22)', () => {
  it('lists Killed By, then Covered By and a run of the covering tests', () => {
    expect(testsMenu({ killing: [killer], covering: [killer, coverer] }, itemOf)).toEqual([
      { kind: 'separator', label: 'Killed By' },
      { kind: 'test', label: 'Tests\\Unit\\PolicyTest::retries', item: 'item retries' },
      { kind: 'separator', label: 'Covered By' },
      { kind: 'test', label: 'Tests\\Unit\\PolicyTest::retries', item: 'item retries' },
      { kind: 'test', label: 'Tests\\Unit\\PolicyTest::stops', item: 'item stops' },
      { kind: 'run', label: 'Run Covering Tests (2)', items: ['item retries', 'item stops'] },
    ]);
  });

  it('leaves out a section with no tests', () => {
    expect(testsMenu({ killing: [killer], covering: [] }, itemOf)).toEqual([
      { kind: 'separator', label: 'Killed By' },
      { kind: 'test', label: 'Tests\\Unit\\PolicyTest::retries', item: 'item retries' },
    ]);
  });

  it('says no tests are known when there are none', () => {
    expect(testsMenu({ killing: [], covering: [] }, itemOf)).toEqual([{ kind: 'none', label: 'No Tests Known for This Mutant' }]);
  });

  it('keeps a test Test Explorer does not have, which neither opens nor runs, and counts it as IDEA does', () => {
    expect(testsMenu({ killing: [], covering: [coverer, outsider] }, itemOf)).toEqual([
      { kind: 'separator', label: 'Covered By' },
      { kind: 'test', label: 'Tests\\Unit\\PolicyTest::stops', item: 'item stops' },
      { kind: 'test', label: 'Vendor\\OtherTest::gone', item: undefined },
      { kind: 'run', label: 'Run Covering Tests (2)', items: ['item stops'] },
    ]);
  });
});

function mutant(hash: string): Mutant {
  return { nodeId: `n-${hash}`, file: '/app/src/Policy.php', mutatorClass: 'Infection\\Mutator\\Boolean\\TrueValue', mutator: 'TrueValue', hash, finished: true };
}

describe('mutationIds (spec S9, criterion 22; `KI:TestoMutationActions.kt:183-190`)', () => {
  it('gives the hashes of the chosen mutants, one per line, in the order chosen', () => {
    expect(mutationIds([mutant('b2'), mutant('a1')])).toBe('b2\na1');
  });

  it('gives each mutant once', () => {
    const one = mutant('a1');
    expect(mutationIds([one, one])).toBe('a1');
  });

  it('gives an empty text for no mutants', () => {
    expect(mutationIds([])).toBe('');
  });
});
