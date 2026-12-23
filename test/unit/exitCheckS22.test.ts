import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import type { Parser } from 'web-tree-sitter';
import { findTests, type FoundChild, type FoundTests } from '../../src/discovery/findTests';
import { loadPhpParser } from '../../src/discovery/phpParser';
import type { DiscoveryRules } from '../../src/discovery/testoRules';
import { testId, type TestLocation } from '../../src/testo/locationHint';
import { placeResult, type Placement } from '../../src/testo/resultPlacement';
import { RunReader } from '../../src/testo/runReader';

/**
 * Spec S2, exit check S2.2 (assumption 3): the items discovery lists before a run receive the results of a real
 * Testo run (`test/fixtures/output/s2.2/`), whose project root is written as `/w`.
 */
const FIXTURE = join(__dirname, '../fixtures/output/s2.2');

let parser: Parser;

beforeAll(async () => {
  parser = await loadPhpParser({
    runtimeDirectory: 'node_modules/web-tree-sitter',
    grammar: 'node_modules/tree-sitter-php/tree-sitter-php.wasm',
  });
});

/** The ids of the items discovery makes for [file], as the Test Explorer tree does. */
function idsOf(file: string, rules: DiscoveryRules): string[] {
  const path = `/w/${file}`;
  const found: FoundTests = findTests(readFileSync(join(FIXTURE, file), 'utf8'), parser, rules);
  const childIds = (test: TestLocation, children: readonly FoundChild[]): string[] =>
    children.flatMap((child) => {
      const location = {
        ...test,
        ...(child.coordinates === undefined ? {} : { coordinates: child.coordinates }),
        ...(child.kind === undefined ? {} : { kind: child.kind }),
      };
      return [testId(location), ...childIds(test, child.children)];
    });
  return [
    testId({ path }),
    ...found.classes.flatMap((cls) => [
      testId({ path, symbol: cls.fqn }),
      ...cls.methods.flatMap((method) => {
        const location = { path, symbol: cls.fqn, member: method.name };
        return [testId(location), ...childIds(location, method.children)];
      }),
    ]),
  ];
}

function place(output: string, ids: readonly string[]): Placement[] {
  const known = new Set(ids);
  const nodes = new Map<string, string>();
  const reader = new RunReader();
  const placed: Placement[] = [];
  for (const event of readFileSync(join(FIXTURE, output), 'utf8').split(/\r?\n/).flatMap((line) => reader.readLine(line))) {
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
  return placed;
}

describe('exit check S2.2', () => {
  it('lists the second inline test of a method as the item its run reports to', () => {
    const add = '/w/src/InlineMath.php::\\Fixture\\InlineMath::add';
    const ids = idsOf('src/InlineMath.php', {});
    expect(ids).toEqual([
      '/w/src/InlineMath.php',
      '/w/src/InlineMath.php::\\Fixture\\InlineMath',
      add,
      `${add}:0:0@inline`,
      `${add}:1:0@inline`,
    ]);
    expect(place('one-inline-of-a-method.txt', ids)).toEqual([
      { kind: 'existing', id: '/w/src/InlineMath.php::\\Fixture\\InlineMath' },
      { kind: 'existing', id: add },
      { kind: 'existing', id: `${add}:1:0@inline` },
    ]);
  });

  it('lists a Rector case as one item, and its fixtures appear under it after a run', () => {
    const cls = '/w/rector/NoopRector.php::\\Fixture\\Rector\\NoopRector';
    const ids = idsOf('rector/NoopRector.php', { rectorFixtures: true });
    expect(ids).toEqual(['/w/rector/NoopRector.php', cls]);
    expect(place('rector-case.txt', ids).map((placement) => [placement.kind, placement.id])).toEqual([
      ['existing', cls],
      ['created', `${cls}::fixture@rector-fixture`],
      ['created', `${cls}::fixture:0:0@rector-fixture`],
      ['created', `${cls}::fixture:0:1@rector-fixture`],
    ]);
  });
});
