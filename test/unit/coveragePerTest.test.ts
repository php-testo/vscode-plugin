import { describe, expect, it } from 'vitest';
import type { MergedFile } from '../../src/coverage/merge';
import { coveringTests, keyOfCoveringName, keyOfItem, linesOfTest, testsByLine } from '../../src/coverage/perTest';

// Names as Testo's coverage-xml writes them (spec S6, assumption 3; IDEA fixture coverage-xml/*.php.xml).
const METHOD = 'Tests\\Data\\Unit\\Internal\\DataProviderInterceptorTest::collectsResultsFromAllProviders';

function merged(tests: Record<number, string[]>): MergedFile {
  const lines = new Map(Object.keys(tests).map((line) => [Number(line), { executed: true }]));
  return {
    path: '/w/src/m.php',
    lines,
    allLines: false,
    tests: new Map(Object.entries(tests).map(([line, names]) => [Number(line), new Set(names)])),
  };
}

describe('keyOfCoveringName (criterion 16)', () => {
  it('takes Class::method to the method of \\Class, case ignored', () => {
    expect(keyOfCoveringName(METHOD)).toBe(keyOfItem({ path: '/w/t.php', symbol: '\\tests\\data\\unit\\internal\\DataProviderInterceptorTest', member: 'COLLECTSRESULTSFROMALLPROVIDERS' }, true));
  });

  it('takes a name with no :: to the function of that FQN', () => {
    expect(keyOfCoveringName('App\\medianOf')).toBe(keyOfItem({ path: '/w/f.php', symbol: '\\App\\medianOf' }, true));
  });

  it('gives no key for a malformed name', () => {
    expect(keyOfCoveringName('')).toBeUndefined();
    expect(keyOfCoveringName('::orphan')).toBeUndefined();
    expect(keyOfCoveringName('Class::')).toBeUndefined();
  });
});

describe('keyOfItem (criterion 16)', () => {
  it('gives a key only to a method or function item, not to a kind child, a data set, a class or a file', () => {
    expect(keyOfItem({ path: '/w/t.php', symbol: '\\A\\T', member: 'm' }, true)).toBeDefined();
    expect(keyOfItem({ path: '/w/t.php', symbol: '\\A\\T', member: 'm', kind: 'bench' }, true)).toBeUndefined();
    expect(keyOfItem({ path: '/w/t.php', symbol: '\\A\\T', member: 'm', coordinates: '0:1' }, true)).toBeUndefined();
    expect(keyOfItem({ path: '/w/t.php', symbol: '\\A\\T' }, false)).toBeUndefined();
    expect(keyOfItem({ path: '/w/t.php' }, false)).toBeUndefined();
  });
});

describe('coveringTests and linesOfTest (criteria 16, 17)', () => {
  const file = merged({ 3: [METHOD, 'App\\medianOf'], 5: [METHOD], 8: ['Gone\\Test::x'] });
  const method = { path: '/w/t.php', symbol: '\\Tests\\Data\\Unit\\Internal\\DataProviderInterceptorTest', member: 'collectsResultsFromAllProviders' };
  const fn = { path: '/w/f.php', symbol: '\\App\\medianOf' };
  const items = new Map([
    [keyOfItem(method, true) ?? '', 'method item'],
    [keyOfItem(fn, true) ?? '', 'function item'],
  ]);

  it('gives the items of the covering tests once each, leaving out a name with no item', () => {
    expect(coveringTests(file, items)).toEqual(['method item', 'function item']);
  });

  it('gives the items covering each line, leaving out lines with none (criterion 19)', () => {
    expect([...testsByLine(file, items)]).toEqual([
      [3, ['method item', 'function item']],
      [5, ['method item']],
    ]);
  });

  it('gives the lines one test covers, and no other', () => {
    expect(linesOfTest(file, keyOfItem(method, true) ?? '')).toEqual([3, 5]);
    expect(linesOfTest(file, keyOfItem(fn, true) ?? '')).toEqual([3]);
    expect(linesOfTest(file, 'unknown')).toEqual([]);
  });
});
