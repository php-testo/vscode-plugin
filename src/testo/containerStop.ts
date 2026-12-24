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
