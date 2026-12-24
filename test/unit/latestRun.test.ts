import { describe, expect, it } from 'vitest';
import { LatestRun } from '../../src/testo/latestRun';

describe('LatestRun', () => {
  it('holds the run started last', () => {
    const latest = new LatestRun<{ name: string }>();
    const first = latest.start(() => ({ name: 'first' }));
    const second = latest.start(() => ({ name: 'second' }));

    expect(latest.get()).toBe(second);
    expect(latest.is(first)).toBe(false);
    expect(latest.is(second)).toBe(true);
  });

  it('holds no run once a start fails, so an older run still going is not the latest', () => {
    const latest = new LatestRun<{ name: string }>();
    const going = latest.start(() => ({ name: 'going' }));

    expect(() => latest.start(() => { throw new Error('EACCES'); })).toThrow('EACCES');

    expect(latest.get()).toBeUndefined();
    expect(latest.is(going)).toBe(false);
  });
});
