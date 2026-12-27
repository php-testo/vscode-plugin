import { describe, expect, it } from 'vitest';
import { listOpenMode, RowClicks } from '../../../src/testo/infection/rowClicks';

// Spec S18 criteria 7, 8 and assumption 2: a tree row's command runs once per click. With `workbench.list.openMode`
// «singleClick» a double-click runs it twice (the first click, then the dblclick), so two calls on one row within 500 ms
// are a double-click; with «doubleClick» the tree runs it on a double-click only, so each call is one.

function clicks(): { readonly rows: RowClicks; readonly at: (ms: number) => void } {
  let now = 0;
  return { rows: new RowClicks(() => now), at: (ms) => { now = ms; } };
}

describe('telling a double-click on a mutant row (spec S18, criteria 7, 8)', () => {
  it('takes one click as a selection, and a second on the same row within 500 ms as a double-click', () => {
    const { rows, at } = clicks();
    at(1000);
    expect(rows.click('m1', 'singleClick')).toBe(false);
    at(1500);
    expect(rows.click('m1', 'singleClick')).toBe(true);
  });

  it('takes a second click after more than 500 ms as a new selection', () => {
    const { rows, at } = clicks();
    at(1000);
    rows.click('m1', 'singleClick');
    at(1501);
    expect(rows.click('m1', 'singleClick')).toBe(false);
    at(1700);
    expect(rows.click('m1', 'singleClick')).toBe(true);
  });

  it('takes clicks on two rows as two selections', () => {
    const { rows, at } = clicks();
    at(1000);
    rows.click('m1', 'singleClick');
    at(1100);
    expect(rows.click('m2', 'singleClick')).toBe(false);
  });

  it('starts over after a double-click, so a third quick click selects only', () => {
    const { rows, at } = clicks();
    at(1000);
    rows.click('m1', 'singleClick');
    at(1100);
    rows.click('m1', 'singleClick');
    at(1200);
    expect(rows.click('m1', 'singleClick')).toBe(false);
  });

  it('takes every call as a double-click when the list opens on double-click', () => {
    const { rows, at } = clicks();
    at(1000);
    expect(rows.click('m1', 'doubleClick')).toBe(true);
    at(5000);
    expect(rows.click('m2', 'doubleClick')).toBe(true);
  });
});

describe('reading workbench.list.openMode (spec S18, assumption 2)', () => {
  it('reads «doubleClick», and anything else as VS Code\'s default «singleClick»', () => {
    expect(listOpenMode('doubleClick')).toBe('doubleClick');
    expect(listOpenMode('singleClick')).toBe('singleClick');
    expect(listOpenMode(undefined)).toBe('singleClick');
    expect(listOpenMode('DoubleClick')).toBe('singleClick');
    expect(listOpenMode(2)).toBe('singleClick');
  });
});
