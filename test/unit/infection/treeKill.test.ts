import { describe, expect, it, vi } from 'vitest';
import { signalTree, treeKillCommand } from '../../../src/testo/infection/treeKill';

describe('treeKillCommand (spec S9, criterion 9)', () => {
  it('ends the tree with taskkill on Windows', () => {
    expect(treeKillCommand('win32', 4242)).toEqual({ file: 'taskkill', args: ['/PID', '4242', '/T', '/F'] });
  });

  it('signals the process group elsewhere', () => {
    expect(treeKillCommand('linux', 4242)).toBeUndefined();
    expect(treeKillCommand('darwin', 4242)).toBeUndefined();
  });
});

describe('signalTree (spec S9, criterion 9)', () => {
  it('sends SIGTERM, then SIGKILL after the grace time to a group still running', async () => {
    vi.useFakeTimers();
    try {
      const sent: string[] = [];
      const reason = await signalTree(4242, new Promise<void>(() => undefined), (pid, signal) => sent.push(`${String(pid)} ${signal}`), 3_000);
      expect(reason).toBeUndefined();
      expect(sent).toEqual(['4242 SIGTERM']);
      vi.advanceTimersByTime(3_000);
      expect(sent).toEqual(['4242 SIGTERM', '4242 SIGKILL']);
    } finally {
      vi.useRealTimers();
    }
  });

  it('sends no SIGKILL once the group has closed, since its id may be reused', async () => {
    vi.useFakeTimers();
    try {
      const sent: string[] = [];
      let close: () => void = () => undefined;
      const closed = new Promise<void>((resolve) => {
        close = resolve;
      });
      await signalTree(4242, closed, (pid, signal) => sent.push(`${String(pid)} ${signal}`), 3_000);
      close();
      await Promise.resolve();
      vi.advanceTimersByTime(3_000);
      expect(sent).toEqual(['4242 SIGTERM']);
    } finally {
      vi.useRealTimers();
    }
  });
});
