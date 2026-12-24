import { describe, expect, it } from 'vitest';
import { serial } from '../../src/serial';

describe('serial', () => {
  it('starts each task once the one before it settled, in the order they came', async () => {
    const enqueue = serial();
    const log: string[] = [];
    let release = (): void => undefined;
    const first = enqueue(async () => {
      log.push('first starts');
      await new Promise<void>((resolve) => {
        release = resolve;
      });
      log.push('first ends');
      return 1;
    });
    const second = enqueue(() => {
      log.push('second');
      return Promise.resolve(2);
    });
    await Promise.resolve();
    expect(log).toEqual(['first starts']);
    release();
    expect(await Promise.all([first, second])).toEqual([1, 2]);
    expect(log).toEqual(['first starts', 'first ends', 'second']);
  });

  it('goes on after a task that failed, and hands the failure to its caller only', async () => {
    const enqueue = serial();
    const failed = enqueue(() => Promise.reject(new Error('no')));
    const next = enqueue(() => Promise.resolve('next'));
    await expect(failed).rejects.toThrow('no');
    await expect(next).resolves.toBe('next');
  });
});
