import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseLocationHint, testId, type TestLocation } from '../../src/testo/locationHint';
import { itemsToOpen, placeResult, retainedCreated, type CreatedItem, type Placement, type ReportedNode } from '../../src/testo/resultPlacement';
import { RunReader } from '../../src/testo/runReader';

const CALC = '/src/tests/CalcTest.php';
const FUNCTIONS = '/src/tests/functions.php';

function at(hint: string): TestLocation {
  const location = parseLocationHint(hint);
  if (location === undefined) {
    throw new Error(`not a hint: ${hint}`);
  }
  return location;
}

function reported(hint: string, testType: string | undefined, name: string, parentNodeId?: string): ReportedNode {
  return {
    location: at(hint),
    name,
    ...(testType === undefined ? {} : { testType }),
    ...(parentNodeId === undefined ? {} : { parentNodeId }),
  };
}

/** A tree with the given item ids and node ids already started on some of them. */
function index(ids: readonly string[], nodes: Readonly<Record<string, string>> = {}) {
  const known = new Set(ids);
  return { has: (id: string) => known.has(id), idOfNode: (nodeId: string) => nodes[nodeId] };
}

const calcFile = testId({ path: CALC });
const calcClass = `${CALC}::\\App\\CalcTest`;
const median = `${calcClass}::median`;

describe('placeResult', () => {
  // S2 criterion 13; nodes of testo-plugin baseline tree-nodes.txt.
  it('records a data set on the child of its kind', () => {
    const node = reported(`php_qn://${CALC}::\\App\\CalcTest::median:0:1`, 'test', 'Dataset #1');
    expect(placeResult(node, index([calcFile, calcClass, median, `${median}:0`, `${median}:0:1@test`]))).toEqual({
      kind: 'existing',
      id: `${median}:0:1@test`,
    });
  });

  it('records a method on the method item', () => {
    const node = reported(`php_qn://${CALC}::\\App\\CalcTest::median`, 'test', 'median');
    expect(placeResult(node, index([calcFile, calcClass, median]))).toEqual({ kind: 'existing', id: median });
  });

  it('records a class of any type on the class item', () => {
    const node = reported(`php_qn://${CALC}::\\App\\CalcTest`, 'bench', 'CalcTest [bench]');
    expect(placeResult(node, index([calcFile, calcClass]))).toEqual({ kind: 'existing', id: calcClass });
  });

  it('records a method that is a test of two kinds on the child of the reported kind', () => {
    const node = reported(`php_qn://${CALC}::\\App\\CalcTest::sumBench`, 'bench', 'sumBench');
    const ids = [calcFile, calcClass, `${calcClass}::sumBench`, `${calcClass}::sumBench@test`, `${calcClass}::sumBench@bench`];
    expect(placeResult(node, index(ids))).toEqual({ kind: 'existing', id: `${calcClass}::sumBench@bench` });
  });

  // S2 criterion 13: one #[TestInline] reports under the method's own tail.
  it('records a method with a single inline test on the method item', () => {
    const node = reported(`php_qn://${CALC}::\\App\\CalcTest::inlineOne`, 'inline', 'inlineOne');
    expect(placeResult(node, index([calcFile, calcClass, `${calcClass}::inlineOne`]))).toEqual({
      kind: 'existing',
      id: `${calcClass}::inlineOne`,
    });
  });

  // S2 criteria 14, 16: `m:0:0` of three types are three items.
  it('creates one item per type for the same coordinates', () => {
    const ids = [calcFile, calcClass, median];
    const placements = ['test', 'inline', 'bench'].map((type) =>
      placeResult(reported(`php_qn://${CALC}::\\App\\CalcTest::median:0:0`, type, 'Dataset #0', '7'), index(ids, { '7': median })),
    );
    expect(placements.map((placement) => placement.id)).toEqual([
      `${median}:0:0@test`,
      `${median}:0:0@inline`,
      `${median}:0:0@bench`,
    ]);
  });

  // S2 criterion 14, first choice: the provider child.
  it('creates a data set under its provider child when there is one', () => {
    const node = reported(`php_qn://${CALC}::\\App\\CalcTest::median:1:3`, 'test', 'Dataset #3', '7');
    expect(placeResult(node, index([calcFile, calcClass, median, `${median}:1`], { '7': median }))).toEqual({
      kind: 'created',
      id: `${median}:1:3@test`,
      label: 'Dataset #3',
      location: { path: CALC, symbol: '\\App\\CalcTest', member: 'median', coordinates: '1:3', kind: 'test' },
      parentId: `${median}:1`,
    });
  });

  // S2 criterion 14, second choice: the item of the parent node.
  it('creates a data set under the item of its parent node', () => {
    const node = reported(`php_qn://${FUNCTIONS}::\\App\\medianOf:0:0`, 'test', 'Dataset #0', '4');
    const fn = `${FUNCTIONS}::\\App\\medianOf`;
    expect(placeResult(node, index([testId({ path: FUNCTIONS }), fn], { '4': fn }))).toMatchObject({
      kind: 'created',
      id: `${fn}:0:0@test`,
      parentId: fn,
    });
  });

  // S2 criterion 14: a Rector fixture is a data set of the rule's batch node, which may itself be new.
  it('creates a Rector fixture under the batch item created before it', () => {
    const rule = '/src/tests/Rector/SomeRector.php::\\App\\Rector\\SomeRector';
    const batch = reported(`php_qn://${rule}::refactor`, 'rector-fixture', 'refactor', '2');
    const fixture = reported(`php_qn://${rule}::refactor:0:2`, 'rector-fixture', 'some_fixture.php.inc', '3');
    const ids = [testId({ path: '/src/tests/Rector/SomeRector.php' }), rule];
    expect(placeResult(batch, index(ids, { '2': rule }))).toMatchObject({
      kind: 'created',
      id: `${rule}::refactor@rector-fixture`,
      parentId: rule,
    });
    expect(placeResult(fixture, index([...ids, `${rule}::refactor@rector-fixture`], { '3': `${rule}::refactor@rector-fixture` }))).toMatchObject({
      kind: 'created',
      id: `${rule}::refactor:0:2@rector-fixture`,
      parentId: `${rule}::refactor@rector-fixture`,
    });
  });

  // S2 criterion 14, last choice: the file item, made if missing; an inherited method in a file with no items.
  it('creates an item under the file item when nothing else exists', () => {
    const node = reported('php_qn:///src/tests/Base/ConcreteTest.php::\\App\\Base\\ConcreteTest::inherited', 'test', 'inherited', '9');
    expect(placeResult(node, index([]))).toEqual({
      kind: 'created',
      id: '/src/tests/Base/ConcreteTest.php::\\App\\Base\\ConcreteTest::inherited@test',
      label: 'inherited',
      location: { path: '/src/tests/Base/ConcreteTest.php', symbol: '\\App\\Base\\ConcreteTest', member: 'inherited', kind: 'test' },
      parentId: '/src/tests/Base/ConcreteTest.php',
    });
  });

  // S2 assumption 1: a `file://` hint is the file item.
  it('maps a case of free functions to the file item', () => {
    const node: ReportedNode = { location: { path: FUNCTIONS }, name: 'functions.php [test]', testType: 'test' };
    expect(placeResult(node, index([]))).toEqual({ kind: 'file', id: testId({ path: FUNCTIONS }) });
  });

  it('places a result with no type or parent node under its own hint id, in the file', () => {
    const node = reported(`php_qn://${CALC}::\\App\\CalcTest::other`, undefined, 'other');
    expect(placeResult(node, index([calcFile, calcClass]))).toMatchObject({ kind: 'created', id: `${calcClass}::other`, parentId: calcFile });
  });
});

// S2 criterion 15.
describe('retainedCreated', () => {
  const created = (id: string, parentId: string): CreatedItem => ({ id, parentId, label: id, location: { path: CALC } });

  it('keeps the created items whose parent still exists, including those under kept created items', () => {
    const items = [
      created(`${median}:0:0@test`, median),
      created(`${calcClass}::gone:0:0@test`, `${calcClass}::gone`),
      created(`${calcClass}::inherited@test`, calcClass),
      created(`${calcClass}::inherited:0:0@test`, `${calcClass}::inherited@test`),
      created(`${calcClass}::gone:0:1@test`, `${calcClass}::gone:0:0@test`),
    ];
    expect(retainedCreated(items, (id) => [calcFile, calcClass, median].includes(id)).map((item) => item.id)).toEqual([
      `${median}:0:0@test`,
      `${calcClass}::inherited@test`,
      `${calcClass}::inherited:0:0@test`,
    ]);
  });
});

// S2 exit check S2.1: the real output of running one data set (test/fixtures/output/s2.1-one-data-set.txt).
describe('placeResult on a recorded run of one data set', () => {
  it('records the class and method on their items and makes the data set under the method', () => {
    const file = '/w/tests/DataProviderTest.php';
    const cls = `${file}::\\Fixture\\Tests\\DataProviderTest`;
    const known = new Set([file, cls, `${cls}::doubles`]);
    const nodes = new Map<string, string>();
    const reader = new RunReader();
    const output = readFileSync(join(__dirname, '../fixtures/output/s2.1-one-data-set.txt'), 'utf8');
    const placed: Placement[] = [];
    for (const event of output.split(/\r?\n/).flatMap((line) => reader.readLine(line))) {
      if (event.kind !== 'started' || event.location === undefined) {
        continue;
      }
      const placement = placeResult(
        {
          location: event.location,
          name: event.name,
          ...(event.testType === undefined ? {} : { testType: event.testType }),
          ...(event.parentNodeId === undefined ? {} : { parentNodeId: event.parentNodeId }),
        },
        { has: (id) => known.has(id), idOfNode: (nodeId) => nodes.get(nodeId) },
      );
      known.add(placement.id);
      nodes.set(event.nodeId, placement.id);
      placed.push(placement);
    }
    expect(placed).toEqual([
      { kind: 'existing', id: cls },
      { kind: 'existing', id: `${cls}::doubles` },
      {
        kind: 'created',
        id: `${cls}::doubles:0:1@test`,
        label: 'Dataset #1 [two]',
        location: { path: file, symbol: '\\Fixture\\Tests\\DataProviderTest', member: 'doubles', coordinates: '0:1', kind: 'test' },
        parentId: `${cls}::doubles`,
      },
    ]);
  });
});

describe('itemsToOpen', () => {
  const DATA = '/w/tests/DataProviderTest.php';
  // The hint of a data set as Testo sends it (test/fixtures/output/s2.1-one-data-set.txt).
  const dataSet = at('php_qn://' + DATA + '::\\Fixture\\Tests\\DataProviderTest::doubles:0:1');

  it('tries the data set of the type, the data set, its provider, then the method', () => {
    const method = DATA + '::\\Fixture\\Tests\\DataProviderTest::doubles';
    expect(itemsToOpen(dataSet, 'test')).toEqual([method + ':0:1@test', method + ':0:1', method + ':0', method]);
  });

  it('tries the test of the type, then the plain test, for a test that is no data set', () => {
    const adds = at('php_qn://' + CALC + '::\\Calc::adds');
    expect(itemsToOpen(adds, 'inline')).toEqual([CALC + '::\\Calc::adds@inline', CALC + '::\\Calc::adds']);
    expect(itemsToOpen(adds, undefined)).toEqual([CALC + '::\\Calc::adds']);
  });

  it('tries the file item for a hint with no symbol', () => {
    expect(itemsToOpen({ path: FUNCTIONS }, 'test')).toEqual([FUNCTIONS]);
  });
});

// S10 criterion 15: the same recorded run, as if Testo ran in a container that sees the host folder D:\fixture as /w.
describe('placeResult on a recorded run from a container', () => {
  it('places every result on the host item the hint names', () => {
    const file = 'd:/fixture/tests/DataProviderTest.php';
    const cls = `${file}::\\Fixture\\Tests\\DataProviderTest`;
    const known = new Set([file, cls, `${cls}::doubles`]);
    const toHost = (path: string): string => (path.startsWith('/w/') ? `D:\\fixture\\${path.slice(3)}` : path);
    const reader = new RunReader(toHost);
    const output = readFileSync(join(__dirname, '../fixtures/output/s2.1-one-data-set.txt'), 'utf8');
    const ids = output
      .split(/\r?\n/)
      .flatMap((line) => reader.readLine(line))
      .flatMap((event) => (event.kind === 'started' && event.location !== undefined ? [testId(event.location)] : []));
    expect(ids).toEqual([cls, `${cls}::doubles`, `${cls}::doubles:0:1`]);
    expect(ids.slice(0, 2).every((id) => known.has(id))).toBe(true);
  });
});
