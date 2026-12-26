import { killProcessTree, type KillTree } from './infection/treeKill';
import { spawnFile } from './spawnFile';
import * as readline from 'node:readline';
import type { ProcessCommand } from './containerCommand';
import { CANCEL_TIMEOUT_MS, closeOrTimeout, killCommand, stillRunningMessage, waitForPid } from './containerStop';
import type { StopToken } from './debugRun';
import type { ProcessLaunch } from './runObserver';
import type { PathMapper } from './pathMapping';
import type { RunStaging } from './staging';

/** What a Testo process needs of a child process; Node's `ChildProcessWithoutNullStreams` is one. */
export interface ChildProcessLike {
  readonly stdout: NodeJS.ReadableStream;
  readonly stderr: NodeJS.ReadableStream;
  /** Undefined until the process started, and for one that could not. */
  readonly pid?: number | undefined;
  kill(): void;
  on(event: 'close', listener: (code: number | null) => void): unknown;
  on(event: 'error', listener: (error: Error) => void): unknown;
}

/** Starts a child process; throws or emits 'error' when it cannot. */
export type SpawnProcess = (
  file: string,
  args: readonly string[],
  options: { readonly cwd: string; readonly env?: Readonly<Record<string, string | undefined>> },
) => ChildProcessLike;

/** Where a process's lines go: the run's output, and the stdout lines that the run reads for results. */
export interface ProcessOutput {
  output(line: string): void;
  readLine(line: string): void;
}

/** Who hears about a process; the panel's `RunObserver` is one. */
export interface ProcessListener {
  processStarted(process: number, folder: string, launch?: ProcessLaunch): void;
  stdout(process: number, line: string): void;
  stderr(process: number, line: string): void;
  processFailed(process: number, message: string): void;
  processExited(process: number, code: number | null): void;
}

/** One Testo process to start: what it runs, where, and who hears about it. */
export interface ProcessSpec {
  readonly output: ProcessOutput;
  readonly command: ProcessCommand;
  /** The line to show when the command cannot start. */
  readonly startError: (reason: string) => string;
  /** The child's whole environment; absent: the extension's own is inherited. */
  readonly environment?: Readonly<Record<string, string | undefined>>;
  /**
   * Under a prefix: stops PHP in the container and gives its pid, when the wrapper wrote one before [closed] settled
   * (S10 criterion 13).
   */
  readonly stopInContainer?: (closed: Promise<void>) => Promise<string | undefined>;
  /** Runs when a process the run abandoned after a cancel closes its output at last (S10 criteria 14, 19). */
  readonly afterAbandoned?: () => void;
  readonly cwd: string;
  readonly folder: string;
  readonly index: number;
  readonly listener: ProcessListener;
  /** Shows a warning outside the run's output, as a notification. */
  readonly warn: (message: string) => void;
  /** Shows an error outside the run's output, as a notification: a command that cannot start (#628). */
  readonly error: (message: string) => void;
  /** Node's `spawn` unless a test gives another. */
  readonly spawn?: SpawnProcess;
  /** Ends a process and its children on Windows; {@link killProcessTree} unless a test gives another. */
  readonly killTree?: KillTree;
}

/**
 * How a process ended: it closed its output; it could not start; or a cancel stopped reading it before it closed its
 * output, so it may still run in the container (S10 criterion 14).
 */
export type ProcessEnd = 'closed' | 'failed' | 'abandoned';

/** Runs one Testo process. */
export function runProcess(spec: ProcessSpec, token: StopToken): Promise<ProcessEnd> {
  const { output: sink, command, listener, index } = spec;
  sink.output(`> ${command.echo}`);
  listener.processStarted(index, spec.folder, {
    command: [command.file, ...command.args],
    cwd: spec.cwd,
    ...(command.container === undefined ? {} : { container: command.container }),
  });
  let exited = false;
  const exit = (code: number | null): void => {
    if (!exited) {
      exited = true;
      listener.processExited(index, code);
    }
  };
  let failed = false;
  const cannotStart = (error: unknown): void => {
    failed = true;
    const reason = error instanceof Error ? error.message : String(error);
    sink.output(spec.startError(reason));
    spec.error(spec.startError(reason));
    listener.processFailed(index, reason);
  };
  let child: ChildProcessLike;
  try {
    // spawn throws at once instead of emitting 'error' for some files.
    child = (spec.spawn ?? nodeSpawn)(command.file, command.args, {
      cwd: spec.cwd,
      ...(spec.environment === undefined ? {} : { env: spec.environment }),
    });
  } catch (error) {
    cannotStart(error);
    exit(null);
    return Promise.resolve('failed');
  }
  let reading = true;
  readline.createInterface({ input: child.stdout }).on('line', (line) => {
    if (reading) {
      sink.readLine(line);
      listener.stdout(index, line);
    }
  });
  readline.createInterface({ input: child.stderr }).on('line', (line) => {
    if (reading) {
      sink.output(line);
      listener.stderr(index, line);
    }
  });
  return new Promise((resolve) => {
    const closed = new Promise<void>((resolveClosed) => {
      child.on('close', (code) => {
        if (reading) {
          sink.output(`Testo exited with code ${String(code)}.`);
          // A process that failed to start still closes, with a negative errno as its code.
          exit(failed ? null : code);
        } else {
          spec.afterAbandoned?.();
        }
        resolveClosed();
      });
    });
    // On Windows a .bat or .cmd PHP runs as a cmd.exe whose PHP outlives a kill of cmd.exe alone (#628), so the whole
    // tree ends; the child alone when that fails.
    const killChild = (): void => {
      const pid = child.pid;
      if (process.platform !== 'win32' || pid === undefined) {
        child.kill();
        return;
      }
      void (spec.killTree ?? killProcessTree)(pid, closed).then((failure) => {
        if (failure !== undefined) {
          child.kill();
        }
      });
    };
    const cancel = token.onCancellationRequested(() => {
      const stopInContainer = spec.stopInContainer;
      if (stopInContainer === undefined) {
        killChild();
        return;
      }
      void stopInContainer(closed).then(async (pid) => {
        killChild();
        const result = await closeOrTimeout(closed, CANCEL_TIMEOUT_MS);
        if (result === 'timeout' && reading) {
          const message = stillRunningMessage(pid);
          sink.output(message);
          spec.warn(message);
          reading = false;
          exit(null);
          resolve('abandoned');
        }
      });
    });
    child.on('error', cannotStart);
    void closed.then(() => {
      cancel.dispose();
      resolve(failed ? 'failed' : 'closed');
    });
  });
}

/**
 * Runs the kill command of S10 criterion 13 for process [index] once its wrapper wrote a pid, waiting a little for it
 * while [closed] has not settled; gives that pid.
 */
export async function stopInContainer(
  staging: RunStaging,
  prefix: readonly string[],
  mapper: PathMapper,
  cwd: string,
  index: number,
  closed: Promise<void>,
): Promise<string | undefined> {
  const pid = await waitForPid(() => staging.readPid(cwd, index), closed);
  if (pid !== undefined) {
    const kill = killCommand(prefix, mapper.toContainer(cwd), pid);
    try {
      spawnFile(kill.file, kill.args, { cwd, stdio: 'ignore' }).on('error', () => undefined);
    } catch {
      // The client already failed to start for the process itself; ending it below is all that is left.
    }
  }
  return pid;
}

const nodeSpawn: SpawnProcess = (file, args, options) =>
  spawnFile(file, args, { cwd: options.cwd, ...(options.env === undefined ? {} : { env: options.env }) });
