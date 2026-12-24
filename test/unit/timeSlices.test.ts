import { describe, expect, it } from 'vitest';
import { inSlices, type SliceClock } from '../../src/discovery/timeSlices';

describe('inSlices (#529)', () => {
  it('does every item in order and yields once a slice has run its time', async () => {
    let time = 0;
    const events: string[] = [];
    const clock: SliceClock = {
      now: () => time,
      pause: () => {
        events.push('pause');
        return Promise.resolve();
      },
    };
    // Each item takes 20 ms; a 50 ms slice holds three (0, 20, 40) and yields at 60.
    await inSlices(
      [1, 2, 3, 4, 5, 6, 7],
      (item) => {
        events.push(`work ${String(item)}`);
        time += 20;
      },
      clock,
      50,
    );
    expect(events).toEqual(['work 1', 'work 2', 'work 3', 'pause', 'work 4', 'work 5', 'work 6', 'pause', 'work 7']);
  });

  it('does not yield for work that fits in one slice', async () => {
    let pauses = 0;
    const clock: SliceClock = {
      now: () => 0,
      pause: () => {
        pauses++;
        return Promise.resolve();
      },
    };
    await inSlices([1, 2, 3], () => undefined, clock, 50);
    expect(pauses).toBe(0);
  });
});
