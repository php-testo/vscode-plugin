import { spawn } from 'node:child_process';

/** Ends the process [pid] and its children; resolves why it could not, or undefined. [closed] resolves once it closed. */
export type KillTree = (pid: number, closed: Promise<void>) => Promise<string | undefined>;

/** The command that ends a process tree on [platform]; undefined where the process group is signalled instead. */
export function treeKillCommand(platform: NodeJS.Platform, pid: number): { file: string; args: string[] } | undefined {
  return platform === 'win32' ? { file: 'taskkill', args: ['/PID', String(pid), '/T', '/F'] } : undefined;
}

/** The time a process group gets after SIGTERM before SIGKILL. */
const KILL_GRACE_MS = 3_000;

/**
 * Sends SIGTERM to the group [pid] leads, then SIGKILL after [graceMs] unless the group closed first: its id may be
 * reused by then.
 */
export function signalTree(
  pid: number,
  closed: Promise<void>,
  signal: (pid: number, signal: NodeJS.Signals) => void = signalGroup,
  graceMs: number = KILL_GRACE_MS,
): Promise<string | undefined> {
  signal(pid, 'SIGTERM');
  const timer = setTimeout(() => {
    signal(pid, 'SIGKILL');
  }, graceMs);
  timer.unref();
  // Cancelled once the leader closed: a SIGKILL to a group that emptied could hit an id reused since. A member that
  // outlived SIGTERM is then left, and the stop counts as confirmed; that trade is the one the S9.1 review asked for.
  void closed.then(() => {
    clearTimeout(timer);
  });
  return Promise.resolve(undefined);
}

/** The tree kill of this platform: taskkill on Windows, the process group elsewhere. */
export const killProcessTree: KillTree = (pid, closed) => {
  const command = treeKillCommand(process.platform, pid);
  if (command === undefined) {
    return signalTree(pid, closed);
  }
  // A taskkill that hangs is not killed: the stop no longer waits for it (its own timeout ends it as unconfirmed), and
  // the next stop starts another.
  return new Promise((resolve) => {
    let errors = '';
    const taskkill = spawn(command.file, command.args, { windowsHide: true });
    taskkill.stderr.on('data', (chunk: Buffer) => {
      errors += chunk.toString();
    });
    taskkill.on('error', (error) => {
      resolve(`taskkill could not start: ${error.message}`);
    });
    taskkill.on('close', (code) => {
      // 128: the process was already gone.
      resolve(code === 0 || code === 128 ? undefined : `taskkill exited with code ${String(code)}: ${errors.trim()}`);
    });
  });
};

/** Signals the group Infection leads (it was spawned detached), or the process alone when there is no group. */
function signalGroup(pid: number, signal: NodeJS.Signals): void {
  try {
    process.kill(-pid, signal);
  } catch {
    try {
      process.kill(pid, signal);
    } catch {
      // Already gone.
    }
  }
}
