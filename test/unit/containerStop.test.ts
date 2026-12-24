import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CANCEL_TIMEOUT_MS, closeOrTimeout, killCommand, readPid, stillRunningMessage, waitForPid } from '../../src/testo/containerStop';

describe('killCommand', () => {
  it('runs the prefix with ${containerCwd} replaced, then kills the process group, else the process', () => {
    const command = killCommand(['docker', 'compose', 'exec', '-T', '-w', '${containerCwd}', 'app'], '/app', '42');
    expect(command.file).toBe('docker');
    expect(command.args).toEqual([
      'compose',
      'exec',
      '-T',
      '-w',
      '/app',
      'app',
      'sh',
      '-c',
      'kill -TERM -"$1" 2>/dev/null || kill -TERM "$1"',
      'testo',
      '42',
    ]);
  });
});

describe('readPid', () => {
  it('reads the pid the wrapper wrote', () => {
    expect(readPid('1234\n')).toBe('1234');
  });

  it('reads no pid from a missing, empty or garbled file', () => {
    expect(readPid(undefined)).toBeUndefined();
    expect(readPid('')).toBeUndefined();
    expect(readPid('12 34')).toBeUndefined();
    expect(readPid('-1')).toBeUndefined();
  });
});

describe('stillRunningMessage', () => {
  it('names the pid when the wrapper wrote one', () => {
    expect(stillRunningMessage('42')).toBe('Testo may still be running in the container (pid 42).');
    expect(stillRunningMessage(undefined)).toBe('Testo may still be running in the container.');
  });
});

describe('closeOrTimeout', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('waits 10 seconds after a cancel', () => {
    expect(CANCEL_TIMEOUT_MS).toBe(10_000);
  });

  it('answers closed when the output closes in time', async () => {
    let close = (): void => undefined;
    const closed = new Promise<void>((resolve) => {
      close = resolve;
    });
    const result = closeOrTimeout(closed, CANCEL_TIMEOUT_MS);
    await vi.advanceTimersByTimeAsync(9_999);
    close();
    await expect(result).resolves.toBe('closed');
  });

  it('answers timeout when the output is still open after the limit', async () => {
    const result = closeOrTimeout(new Promise<void>(() => undefined), CANCEL_TIMEOUT_MS);
    await vi.advanceTimersByTimeAsync(10_000);
    await expect(result).resolves.toBe('timeout');
  });
});

describe('waitForPid', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  const open = new Promise<void>(() => undefined);

  it('gives the pid at once when the wrapper already wrote it', async () => {
    await expect(waitForPid(() => '42', open)).resolves.toBe('42');
  });

  it('reads the pid file again every 200 ms until the wrapper writes it', async () => {
    let reads = 0;
    const pid = waitForPid(() => (++reads === 4 ? '42' : undefined), open);
    await vi.advanceTimersByTimeAsync(600);
    await expect(pid).resolves.toBe('42');
    expect(reads).toBe(4);
  });

  it('gives up after 2 seconds without a pid', async () => {
    let reads = 0;
    const pid = waitForPid(() => {
      reads += 1;
      return undefined;
    }, open);
    await vi.advanceTimersByTimeAsync(1_999);
    expect(reads).toBe(10);
    await vi.advanceTimersByTimeAsync(1);
    await expect(pid).resolves.toBeUndefined();
    expect(reads).toBe(11);
  });

  it('stops waiting when the process closes first', async () => {
    let close = (): void => undefined;
    const closed = new Promise<void>((resolve) => {
      close = resolve;
    });
    let reads = 0;
    const pid = waitForPid(() => {
      reads += 1;
      return undefined;
    }, closed);
    await vi.advanceTimersByTimeAsync(300);
    close();
    await expect(pid).resolves.toBeUndefined();
    await vi.advanceTimersByTimeAsync(2_000);
    expect(reads).toBe(2);
  });
});
