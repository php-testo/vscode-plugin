import { describe, expect, it } from 'vitest';
import { runsOnlyInSubclasses } from '../../src/testo/abstractItems';

describe('runsOnlyInSubclasses: an item a run must leave out until abstract runs come (spec S2, criterion 23)', () => {
  it.each([
    ['an item of an abstract class', true, [], true],
    ['an ordinary item', false, [false, false], false],
    ['a file of abstract classes only', false, [true, true], true],
    ['a file with an abstract and a concrete class', false, [true, false], false],
    ['an item with no children', false, [], false],
  ] as const)('%s', (_, own, children, expected) => {
    expect(runsOnlyInSubclasses(own, children)).toBe(expected);
  });
});
