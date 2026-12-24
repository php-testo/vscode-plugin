import { describe, expect, it } from 'vitest';
import { CoverageByRun } from '../../src/coverage/store';

describe('CoverageByRun (criteria 15, 26)', () => {
  it('finds the merged file behind each coverage entry of a run', () => {
    const store = new CoverageByRun<string, string, number>();
    store.add('run 1', [['math.php', 1], ['other.php', 2]]);
    expect(store.fileOf('math.php')).toBe(1);
    expect(store.fileOf('other.php')).toBe(2);
    expect(store.fileOf('unknown.php')).toBeUndefined();
  });

  it('drops the coverage of a disposed run and keeps the other runs', () => {
    const store = new CoverageByRun<string, string, number>();
    store.add('run 1', [['a', 1]]);
    store.add('run 2', [['b', 2]]);
    store.forget('run 1');
    expect(store.fileOf('a')).toBeUndefined();
    expect(store.fileOf('b')).toBe(2);
    store.forget('run 1');
    expect(store.fileOf('b')).toBe(2);
  });
});
