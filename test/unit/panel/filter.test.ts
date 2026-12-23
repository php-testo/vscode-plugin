import { describe, expect, it } from 'vitest';
import { visibleNodes } from '../../../src/panel/model/filter';
import type { PanelNode } from '../../../src/panel/model/runTree';

/** Suite > Case > (a passed, b failed); Suite > Other > (c passed). */
const nodes: Record<string, PanelNode> = {
  suite: { id: 'suite', name: 'Suite', isSuite: true, children: ['case', 'other'], status: 'failed' },
  case: { id: 'case', name: 'Case', isSuite: true, children: ['a', 'b'], status: 'failed' },
  a: { id: 'a', name: 'a', isSuite: false, children: [], status: 'passed' },
  b: { id: 'b', name: 'b', isSuite: false, children: [], status: 'failed' },
  other: { id: 'other', name: 'Other', isSuite: true, children: ['c'], status: 'passed' },
  c: { id: 'c', name: 'c', isSuite: false, children: [], status: 'passed' },
};

describe('visibleNodes', () => {
  it('shows every node without a filter', () => {
    expect(visibleNodes(['suite'], nodes, null)).toBeUndefined();
  });

  it('keeps only the tests of the status and the groups that hold them', () => {
    expect([...(visibleNodes(['suite'], nodes, 'failed') ?? [])].sort()).toEqual(['b', 'case', 'suite']);
  });

  it('keeps tests of the status under different groups', () => {
    expect([...(visibleNodes(['suite'], nodes, 'passed') ?? [])].sort()).toEqual(['a', 'c', 'case', 'other', 'suite']);
  });

  it('keeps nothing when no test has the status', () => {
    expect(visibleNodes(['suite'], nodes, 'risky')?.size).toBe(0);
  });
});
