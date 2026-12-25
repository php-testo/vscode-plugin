import { describe, expect, it } from 'vitest';
import type { PanelNode } from '../../../src/panel/model/runModel';
import { NodeTargets, nodeItem } from '../../../src/panel/model/nodeTarget';

// S12 criteria 11 and 14: a run-tree node reruns the Test Explorer item that S4's Open would open; a node that maps to
// none gets no run entries.

const DATA = 'c:/w/tests/DataProviderTest.php';
const METHOD = `${DATA}::\\Fixture\\Tests\\DataProviderTest::doubles`;
const CLASS = `${DATA}::\\Fixture\\Tests\\DataProviderTest`;

function node(id: string, extra: Partial<PanelNode> = {}): PanelNode {
  return { id, name: id, children: [], isSuite: false, status: 'passed', ...extra };
}

/** The item ids the fixture workspace's discovery makes for DataProviderTest.php, plus one data set the run created. */
const items = new Set([DATA, CLASS, METHOD, `${METHOD}:0:1`]);
const exists = (id: string): boolean => items.has(id);
const sameFile = (file: string): string => file;

describe('nodeItem', () => {
  it('maps a test, a data set, a class and a file to their items', () => {
    expect(nodeItem(node('t', { locationHint: `php_qn://${METHOD}`, testType: 'test' }), sameFile, exists)).toBe(METHOD);
    expect(nodeItem(node('d', { locationHint: `php_qn://${METHOD}:0:1`, testType: 'test' }), sameFile, exists)).toBe(`${METHOD}:0:1`);
    expect(nodeItem(node('c', { locationHint: `php_qn://${CLASS}`, isSuite: true }), sameFile, exists)).toBe(CLASS);
    expect(nodeItem(node('f', { locationHint: `php_qn://${DATA}`, isSuite: true }), sameFile, exists)).toBe(DATA);
  });

  it('maps a data set with no item of its own to its method, as Open does', () => {
    expect(nodeItem(node('d', { locationHint: `php_qn://${METHOD}:0:3`, testType: 'test' }), sameFile, exists)).toBe(METHOD);
  });

  it('maps a node with no location, such as a folder group or a run-level suite, to nothing', () => {
    expect(nodeItem(node('Unit', { isSuite: true }), sameFile, exists)).toBeUndefined();
  });

  it('maps a test whose file has no item, gone or never discovered, to nothing', () => {
    expect(nodeItem(node('g', { locationHint: 'php_qn://C:/w/tests/GoneTest.php::\\GoneTest::a' }), sameFile, exists)).toBeUndefined();
  });

  it('reads the hint with the host path of a file Testo named in a container', () => {
    const toHost = (file: string): string => file.replace('/app/', 'c:/w/');
    expect(nodeItem(node('t', { locationHint: 'php_qn:///app/tests/DataProviderTest.php::\\Fixture\\Tests\\DataProviderTest::doubles' }), toHost, exists)).toBe(METHOD);
  });
});

describe('NodeTargets', () => {
  const nodes = {
    a: node('a', { locationHint: `php_qn://${METHOD}` }),
    b: node('b', { isSuite: true }),
    // A running node: no status yet.
    c: { id: 'c', name: 'c', children: [], isSuite: false, locationHint: `php_qn://${CLASS}` },
  };

  it('lists the runnable nodes and the item of each', () => {
    const targets = new NodeTargets((each) => nodeItem(each, sameFile, exists));

    expect(targets.runnable(nodes)).toEqual(['a', 'c']);
    expect(targets.itemOf(nodes, 'a')).toBe(METHOD);
    expect(targets.itemOf(nodes, 'b')).toBeUndefined();
    expect(targets.itemOf(nodes, 'missing')).toBeUndefined();
  });

  it('asks again for a running node only, until the next run clears what it knows', () => {
    const asked: string[] = [];
    const targets = new NodeTargets((each) => {
      asked.push(each.id);
      return nodeItem(each, sameFile, exists);
    });

    targets.runnable(nodes);
    targets.runnable(nodes);
    expect(asked).toEqual(['a', 'b', 'c', 'c']);

    targets.clear();
    targets.runnable(nodes);
    expect(asked).toEqual(['a', 'b', 'c', 'c', 'a', 'b', 'c']);
  });
});
