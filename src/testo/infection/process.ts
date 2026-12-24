import { spawn } from 'node:child_process';
import { rmSync } from 'node:fs';
import type { ProcessCommand } from '../containerCommand';
import type { StopInContainer } from './container';
import type { MutationStream } from './stream';

/** How an Infection process ended, or what a stop of it found. */
export type ToolOutcome =
  | { readonly kind: 'exited'; readonly exitCode: number | null }
  | { readonly kind: 'stopped'; readonly exitCode: number | null }
  | { readonly kind: 'notStarted'; readonly reason: string }
  /** Told to stop, it did not close in time: it may still run and read its inputs (criterion 9). */
  | { readonly kind: 'unconfirmed'; readonly reason: string };

/** What a mutation run needs of a child process; Node's `ChildProcess` with pipes is one. */
export interface ToolChild {
  readonly pid?: number | undefined;
  readonly stdout: NodeJS.ReadableStream;
  readonly stderr: NodeJS.ReadableStream;
  on(event: 'close', listener: (code: number | null) => void): unknown;
  on(event: 'error', listener: (error: Error) => void): unknown;
}

export type SpawnTool = (
  file: string,
  args: readonly string[],
  options: { readonly cwd: string; readonly env?: Readonly<Record<string, string | undefined>> },
) => ToolChild;

/**
 * Ends the process [pid] and its children; resolves why it could not, or undefined. [closed] resolves once the process
 * has closed: nothing may be signalled after it, since the id may belong to another process by then.
 */
export type KillTree = (pid: number, closed: Promise<void>) => Promise<string | undefined>;

export interface InfectionProcessSpec {
  /** `<testo.php> <infection> <arguments>` (criterion 6); one under a command prefix needs [stopInContainer] ({@link PREFIX_REFUSED}). */
  readonly command: ProcessCommand;
  readonly cwd: string;
  /** The child's whole environment; absent: the extension's own is inherited. */
  readonly environment?: Readonly<Record<string, string | undefined>>;
  /** Gets the command line first, then every chunk Infection prints; its `onLine` is what `stream.log` keeps. */
  readonly stream: MutationStream;
  /** The copied reports, `<run folder>/p<N>/infection/<ms>/coverage`, deleted once no process can read them. */
  readonly coverage: string;
  /** Runs once the process is known to be gone and the copy is deleted: the run's inputs may be released. */
  readonly onReleased?: () => void;
  /** Under a command prefix: kills Infection in the container before a stop ends the local client (spec S10, criterion 13). */
  readonly stopInContainer?: StopInContainer;
  readonly spawn?: SpawnTool;
  readonly killTree?: KillTree;
  /** Deletes the coverage copy; `rmSync` unless a test gives another. */
  readonly remove?: (path: string) => void;
  /** Gets why a clean-up after the process failed; the outcome stands. */
  readonly warn?: (message: string) => void;
  /** How long a stop waits for the process to close; 10 s unless a test gives another. */
  readonly stopTimeoutMs?: number;
}

export interface InfectionProcess {
  /** The first outcome: the exit, a confirmed stop, or the unconfirmed stop that left the process behind. */
  readonly ended: Promise<ToolOutcome>;
  /** Ends the process tree; after an unconfirmed stop, tries again (criterion 9, «Use Stop to try again»). */
  stop(): Promise<ToolOutcome>;
  /** Whether a stop went unconfirmed and the process has not closed since. */
  readonly holdsProcess: boolean;
}

const STOP_TIMEOUT_MS = 10_000;

/** Why a stop under a prefix is not confirmed: the wrapper has not written Infection's pid in the container yet. */
export const PID_UNKNOWN = "Infection's process id in the container is not known yet";

/**
 * Why a command under `testo.commandPrefix` without a container stop is not run: a stop would kill only the local
 * client, while Infection in the container kept running and reading the copy deleted under it.
 */
export const PREFIX_REFUSED = 'Mutation testing does not run under testo.commandPrefix yet';

/**
 * Runs Infection in the process's working directory (spec S9, criteria 6, 9; `KI:TestoToolProcess.kt`): its output
 * goes to [spec.stream], the coverage copy goes once the process has exited, and a stop ends the whole tree, since
 * Infection runs its tests in child processes. A stop that cannot confirm the end keeps the copy and stops reading.
 */
export function startInfection(spec: InfectionProcessSpec): InfectionProcess {
  const stopTimeout = spec.stopTimeoutMs ?? STOP_TIMEOUT_MS;
  const killTree = spec.killTree ?? killProcessTree;
  let settle: (outcome: ToolOutcome) => void = () => undefined;
  const ended = new Promise<ToolOutcome>((resolve) => {
    let settled = false;
    settle = (outcome) => {
      if (!settled) {
        settled = true;
        resolve(outcome);
      }
    };
  });
  const remove = spec.remove ?? ((target: string) => { rmSync(target, { recursive: true, force: true }); });
  const warn = (error: unknown): void => {
    spec.warn?.(messageOf(error));
  };
  let released = false;
  // Runs from the 'close' listener too: a throw there would skip the outcome and leak the lease (an indexer's EBUSY).
  const release = (): void => {
    if (released) {
      return;
    }
    released = true;
    try {
      remove(spec.coverage);
    } catch (error) {
      spec.warn?.(`Could not delete ${spec.coverage}: ${messageOf(error)}`);
    }
    try {
      spec.onReleased?.();
    } catch (error) {
      warn(error);
    }
  };

  if ((spec.command.container?.prefix.length ?? 0) > 0 && spec.stopInContainer === undefined) {
    release();
    settle({ kind: 'notStarted', reason: PREFIX_REFUSED });
    return { ended, stop: () => ended, holdsProcess: false };
  }
  spec.stream.feed(`$ ${spec.command.echo}\n`, 'stdout');
  let child: ToolChild;
  try {
    child = (spec.spawn ?? nodeSpawn)(spec.command.file, spec.command.args, {
      cwd: spec.cwd,
      ...(spec.environment === undefined ? {} : { env: spec.environment }),
    });
  } catch (error) {
    release();
    settle({ kind: 'notStarted', reason: messageOf(error) });
    return { ended, stop: () => ended, holdsProcess: false };
  }

  let reading = true;
  let stopping = false;
  let unconfirmed = false;
  let closedCode: { readonly code: number | null } | undefined;
  // Read after an await, where the compiler still holds the value it narrowed before it.
  const closedNow = (): { readonly code: number | null } | undefined => closedCode;
  let startError: string | undefined;
  for (const [from, readable] of [
    ['stdout', child.stdout],
    ['stderr', child.stderr],
  ] as const) {
    readable.setEncoding('utf8');
    readable.on('data', (chunk: string) => {
      if (reading) {
        spec.stream.feed(chunk, from);
      }
    });
  }
  child.on('error', (error) => {
    startError ??= error.message;
  });
  const closed = new Promise<number | null>((resolve) => {
    child.on('close', (code) => {
      closedCode = { code };
      if (reading) {
        reading = false;
        spec.stream.flush();
      }
      if (startError !== undefined) {
        settle({ kind: 'notStarted', reason: startError });
      } else {
        settle(stopping ? { kind: 'stopped', exitCode: code } : { kind: 'exited', exitCode: code });
      }
      resolve(code);
      release();
    });
  });

  /** The process may still run and read its inputs: they stay until it closes or a later stop confirms it (criterion 9). */
  const leftRunning = (reason: string): ToolOutcome => {
    unconfirmed = true;
    reading = false;
    const outcome: ToolOutcome = { kind: 'unconfirmed', reason };
    settle(outcome);
    return outcome;
  };

  let stopInFlight: Promise<ToolOutcome> | undefined;
  // One kill for stops asked at the same time (`KI:TestoToolEnvironment.kt` stop: the attempt not done is returned).
  const stop = (): Promise<ToolOutcome> => {
    stopInFlight ??= stopOnce().finally(() => {
      stopInFlight = undefined;
    });
    return stopInFlight;
  };

  const stopOnce = async (): Promise<ToolOutcome> => {
    if (closedCode !== undefined) {
      // After an unconfirmed stop the process closed by itself: its id may belong to another process now.
      return unconfirmed ? { kind: 'stopped', exitCode: closedCode.code } : ended;
    }
    stopping = true;
    if (spec.stopInContainer !== undefined) {
      const containerPid = await spec.stopInContainer(closed.then(() => undefined));
      // Closed while the container was told to stop: the local id may belong to another process now.
      const closedMeanwhile = closedNow();
      if (closedMeanwhile !== undefined) {
        return { kind: 'stopped', exitCode: closedMeanwhile.code };
      }
      if (containerPid === undefined) {
        // Ending the local client now would leave Infection running in the container on a copy its close deletes.
        return leftRunning(PID_UNKNOWN);
      }
    }
    const pid = child.pid;
    let reason: string | undefined;
    // The wait starts with the kill, so a kill that never ends (a hung taskkill) still ends the stop in time.
    const within = closedWithin(closed, stopTimeout);
    if (pid === undefined) {
      reason = 'Infection has no process id';
    } else {
      killTree(pid, closed.then(() => undefined)).then(
        (why) => {
          reason = why;
        },
        (error: unknown) => {
          reason = messageOf(error);
        },
      );
    }
    const code = await within;
    if (code !== undefined) {
      return { kind: 'stopped', exitCode: code.code };
    }
    return leftRunning(reason ?? `Infection did not exit within ${String(stopTimeout / 1000)} s after it was told to stop`);
  };

  return {
    ended,
    stop,
    get holdsProcess() {
      return unconfirmed && closedCode === undefined;
    },
  };
}

/** The command that ends a process tree on [platform]; undefined where the process group is signalled instead. */
export function treeKillCommand(platform: NodeJS.Platform, pid: number): { file: string; args: string[] } | undefined {
  return platform === 'win32' ? { file: 'taskkill', args: ['/PID', String(pid), '/T', '/F'] } : undefined;
}

/** `B:300`. */
export function unconfirmedText(reason: string): string {
  return `Could not confirm that Infection has stopped: ${reason}. Its temporary files are kept. Use Stop to try again.`;
}

/** `B:301`: an unconfirmed stop found after a restart. */
export function unconfirmedRestoredText(reason: string): string {
  return `The previous session could not confirm that Infection stopped: ${reason}. Its temporary files are kept; the process may still be running in that interpreter.`;
}

/** `B:302`: before a new start on a process whose earlier run went unconfirmed. */
export function mayLingerText(reason: string): string {
  return `An earlier Infection process of this run may still be running (${reason}): check the processes in that interpreter.`;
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
  void closed.then(() => {
    clearTimeout(timer);
  });
  return Promise.resolve(undefined);
}

const killProcessTree: KillTree = (pid, closed) => {
  const command = treeKillCommand(process.platform, pid);
  if (command === undefined) {
    return signalTree(pid, closed);
  }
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

function closedWithin(closed: Promise<number | null>, ms: number): Promise<{ readonly code: number | null } | undefined> {
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      resolve(undefined);
    }, ms);
    void closed.then((code) => {
      clearTimeout(timer);
      resolve({ code });
    });
  });
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

const nodeSpawn: SpawnTool = (file, args, options) =>
  spawn(file, [...args], {
    cwd: options.cwd,
    ...(options.env === undefined ? {} : { env: options.env }),
    // A group of its own on Unix, so a stop reaches Infection's test processes too.
    detached: process.platform !== 'win32',
    windowsHide: true,
  });
