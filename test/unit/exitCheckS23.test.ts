import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { itemsOf, type ItemSpec } from '../../src/discovery/testItems';
import type { WorkspaceIndex } from '../../src/discovery/workspaceIndex';
import { CopyOutcomes } from '../../src/testo/abstractRuns';
import { testId } from '../../src/testo/locationHint';
import { placeResult } from '../../src/testo/resultPlacement';
import { RunReader } from '../../src/testo/runReader';
import { fixtureIndex } from './fixtureIndex';

/**
 * Spec S2, exit check S2.3 (assumption 2): an abstract test runs in its subclasses, and a real Testo run
 * (`test/fixtures/output/s2.3/`, project root `/w`) reports it under each concrete class.
 */
const FIXTURE = join(__dirname, '../fixtures/output/s2.3');
const ABSTRACT = '/w/tests/Base/AbstractBaseTest.php::\\Fixture\\Tests\\Base\\AbstractBaseTest';
const IN_ONE = '/w/tests/Base/OneTest.php::\\Fixture\\Tests\\Base\\OneTest::inherited';
const IN_TWO = '/w/tests/Base/TwoTest.php::\\Fixture\\Tests\\Base\\TwoTest::inherited';

let index: WorkspaceIndex;

beforeAll(async () => {
  index = await fixtureIndex(FIXTURE, '/w/');
});

function itemsOfFile(path: string): ItemSpec[] {
  return itemsOf(path, index.testsOf(path, () => ({})));
}

function idsOf(items: readonly ItemSpec[]): string[] {
  return items.flatMap((item) => [testId(item.location), ...idsOf(item.children)]);
}

/** Reads the recorded run: the item each started test reports to, and the outcome of each. */
function outcomesOf(known: ReadonlySet<string>, copies: CopyOutcomes): string[] {
  const nodes = new Map<string, string>();
  const placed: string[] = [];
  const reader = new RunReader();
  const lines = readFileSync(join(FIXTURE, 'inherited-in-two-subclasses.txt'), 'utf8').split(/\r?\n/);
  for (const event of lines.flatMap((line) => reader.readLine(line))) {
    if (event.kind === 'started' && event.location !== undefined) {
      const node = {
        location: event.location,
        name: event.name,
        ...(event.parentNodeId === undefined ? {} : { parentNodeId: event.parentNodeId }),
      };
      const placement = placeResult(node, { has: (id) => known.has(id), idOfNode: (nodeId) => nodes.get(nodeId) });
      nodes.set(event.nodeId, placement.id);
      placed.push(`${placement.kind} ${placement.id}`);
    } else if (event.kind === 'passed' || event.kind === 'skipped') {
      copies.record(nodes.get(event.nodeId) ?? '', event.kind);
    } else if (event.kind === 'failed') {
      copies.record(nodes.get(event.nodeId) ?? '', event.status === 'failed' ? 'failed' : 'errored');
    }
  }
  return placed;
}

describe('exit check S2.3', () => {
  it('runs the abstract test as its copy in each subclass', () => {
    const [abstractClass] = itemsOfFile('/w/tests/Base/AbstractBaseTest.php');
    expect(abstractClass?.runsIn?.map((copy) => testId(copy))).toEqual([IN_ONE, IN_TWO]);
  });

  it('places each reported copy on the item of its subclass and gives the abstract items the worst outcome', () => {
    const known = new Set(idsOf([...itemsOfFile('/w/tests/Base/OneTest.php'), ...itemsOfFile('/w/tests/Base/TwoTest.php')]));
    const copies = new CopyOutcomes(
      new Map([
        [ABSTRACT, [IN_ONE, IN_TWO]],
        [`${ABSTRACT}::inherited`, [IN_ONE, IN_TWO]],
      ]),
    );
    expect(outcomesOf(known, copies)).toEqual([
      'existing /w/tests/Base/OneTest.php::\\Fixture\\Tests\\Base\\OneTest',
      `existing ${IN_ONE}`,
      'existing /w/tests/Base/TwoTest.php::\\Fixture\\Tests\\Base\\TwoTest',
      `existing ${IN_TWO}`,
    ]);
    expect(copies.worst()).toEqual(
      new Map([
        [ABSTRACT, 'failed'],
        [`${ABSTRACT}::inherited`, 'failed'],
      ]),
    );
  });
});
