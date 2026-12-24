import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { CopyOutcomes, distinctTargets, runTargetsOf, worstOutcome } from '../../src/testo/abstractRuns';
import { placeResult } from '../../src/testo/resultPlacement';
import { RunReader } from '../../src/testo/runReader';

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

  it('runs a file of abstract classes only as their copies: Testo finds no test in the file itself', () => {
    expect(runTargetsOf({ path: ABSTRACT.path }, undefined, [[IN_ONE], [IN_TWO]])).toEqual([IN_ONE, IN_TWO]);
  });

  it('runs a file with a concrete class or a function as itself and the copies of its abstract classes', () => {
    const file = { path: ABSTRACT.path };
    expect(runTargetsOf(file, undefined, [[IN_ONE], undefined])).toEqual([file, IN_ONE]);
  });

  it('runs a file with no item under it as itself', () => {
    const file = { path: 'tests/EmptyTest.php' };
    expect(runTargetsOf(file, undefined, [])).toEqual([file]);
  });
});

describe('distinctTargets: each test once in a run', () => {
  const ONE_FILE = { path: IN_ONE.path };
  const ONE_CLASS = { path: IN_ONE.path, symbol: IN_ONE.symbol };

  it('drops a target given twice', () => {
    expect(distinctTargets([IN_ONE, IN_TWO, { ...IN_ONE }])).toEqual([IN_ONE, IN_TWO]);
  });

  it('drops a copy that its whole file already runs', () => {
    expect(distinctTargets([ONE_FILE, IN_ONE, IN_TWO])).toEqual([ONE_FILE, IN_TWO]);
  });

  it('drops a copy that its class already runs, whichever comes first', () => {
    expect(distinctTargets([IN_ONE, IN_TWO, ONE_CLASS])).toEqual([IN_TWO, ONE_CLASS]);
  });

  it('drops a data set that its method already runs', () => {
    expect(distinctTargets([IN_ONE, { ...IN_ONE, coordinates: '0:1' }])).toEqual([IN_ONE]);
  });

  it('compares paths in one spelling', () => {
    const copy = { path: 'D:\\w\\OneTest.php', symbol: IN_ONE.symbol, member: 'inherited' };
    expect(distinctTargets([{ path: 'd:/w/OneTest.php' }, copy])).toEqual([{ path: 'd:/w/OneTest.php' }]);
  });

  it('keeps a method of another class in the same file', () => {
    const other = { path: IN_ONE.path, symbol: '\\App\\Base\\OtherTest', member: 'inherited' };
    expect(distinctTargets([ONE_CLASS, other])).toEqual([ONE_CLASS, other]);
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
  it('gives each abstract item the worst outcome of its copies once every copy reported', () => {
    const outcomes = new CopyOutcomes(
      new Map([
        ['abstract-class', ['one::inherited', 'two::inherited', 'two::other']],
        ['abstract-method', ['one::inherited', 'two::inherited']],
        ['not-run', ['three::inherited']],
        ['partly-run', ['one::inherited', 'three::inherited']],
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

  it('takes a copy with a data provider from its data sets: Testo reports only those as tests', () => {
    // The real S2.1 run of one data set (test/fixtures/output/s2.1-one-data-set.txt), recorded as RunSession does.
    const cls = '/w/tests/DataProviderTest.php::\\Fixture\\Tests\\DataProviderTest';
    const outcomes = new CopyOutcomes(new Map([['abstract::doubles', [`${cls}::doubles`]]]));
    const known = new Set([cls, `${cls}::doubles`]);
    const nodes = new Map<string, string>();
    const reader = new RunReader();
    const output = readFileSync(join(__dirname, '../fixtures/output/s2.1-one-data-set.txt'), 'utf8');
    for (const event of output.split(/\r?\n/).flatMap((line) => reader.readLine(line))) {
      if (event.kind === 'started' && event.location !== undefined) {
        const node = {
          location: event.location,
          name: event.name,
          ...(event.testType === undefined ? {} : { testType: event.testType }),
          ...(event.parentNodeId === undefined ? {} : { parentNodeId: event.parentNodeId }),
        };
        const placement = placeResult(node, { has: (id) => known.has(id), idOfNode: (nodeId) => nodes.get(nodeId) });
        known.add(placement.id);
        nodes.set(event.nodeId, placement.id);
      } else if (event.kind === 'passed' || event.kind === 'skipped') {
        outcomes.record(nodes.get(event.nodeId) ?? '', event.kind);
      }
    }
    expect(outcomes.worst()).toEqual(new Map([['abstract::doubles', 'passed']]));
  });

  it('counts the copies a stopped run errored', () => {
    const outcomes = new CopyOutcomes(new Map([['abstract', ['one::inherited', 'two::inherited']]]));
    outcomes.record('one::inherited', 'passed');
    outcomes.record('two::inherited', 'errored');
    expect(outcomes.worst()).toEqual(new Map([['abstract', 'errored']]));
  });
});
