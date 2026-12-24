import { withContainerCwd } from './containerCommand';

/**
 * Stops PHP in the container (spec S10, criterion 13): its process group first, so workers it started stop too, and
 * the process alone when it leads no group. `testo` fills `$0`, the pid is `$1`. No `--` before the negative pid: dash, the
 * `/bin/sh` of Debian images, and busybox refuse it.
 */
export const KILL_SCRIPT = 'kill -TERM -"$1" 2>/dev/null || kill -TERM "$1"';

/** How long a cancelled process may keep its output open before the run ends without it (criterion 14). */
export const CANCEL_TIMEOUT_MS = 10_000;

/** The command that stops process [pid] in the container through [prefix]. */
export function killCommand(prefix: readonly string[], containerCwd: string, pid: string): { file: string; args: string[] } {
  const [file = '', ...rest] = withContainerCwd(prefix, containerCwd);
  return { file, args: [...rest, 'sh', '-c', KILL_SCRIPT, 'testo', pid] };
}

/** The pid in the wrapper's pid file; undefined when the file is missing or holds no pid. */
export function readPid(text: string | undefined): string | undefined {
  const pid = text?.trim();
  return pid !== undefined && /^\d+$/.test(pid) ? pid : undefined;
}

/** The warning when a cancelled process did not close its output in time (criterion 14). */
export function stillRunningMessage(pid: string | undefined): string {
  return `Testo may still be running in the container${pid === undefined ? '' : ` (pid ${pid})`}.`;
}

/** Whether [closed] settles within [ms]. */
export function closeOrTimeout(closed: Promise<void>, ms: number): Promise<'closed' | 'timeout'> {
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      resolve('timeout');
    }, ms);
    void closed.then(() => {
      clearTimeout(timer);
      resolve('closed');
    });
  });
}

/** How often and how long a cancel reads the pid file again while the wrapper has not written it yet. */
export const PID_RETRY_MS = 200;
export const PID_WAIT_MS = 2_000;

/**
 * The pid [read] gives, read again every [interval] ms for up to [limit] ms while it gives none, since a cancel right
 * after the start can come before the wrapper wrote its pid file; undefined when [closed] settles first or time runs out.
 */
export function waitForPid(
  read: () => string | undefined,
  closed: Promise<void>,
  interval = PID_RETRY_MS,
  limit = PID_WAIT_MS,
): Promise<string | undefined> {
  return new Promise((resolve) => {
    let waited = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let done = false;
    const finish = (pid: string | undefined): void => {
      done = true;
      clearTimeout(timer);
      resolve(pid);
    };
    const attempt = (): void => {
      const pid = read();
      if (pid !== undefined || waited >= limit) {
        finish(pid);
        return;
      }
      waited += interval;
      timer = setTimeout(attempt, interval);
    };
    void closed.then(() => {
      if (!done) {
        finish(undefined);
      }
    });
    attempt();
  });
}
