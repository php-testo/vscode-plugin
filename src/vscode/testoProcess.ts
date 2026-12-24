import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import * as readline from 'node:readline';
import * as vscode from 'vscode';
import type { ProcessCommand } from '../testo/containerCommand';
import { CANCEL_TIMEOUT_MS, closeOrTimeout, killCommand, stillRunningMessage, waitForPid } from '../testo/containerStop';
import type { StopToken } from '../testo/debugRun';
import type { PathMapper } from '../testo/pathMapping';
import type { RunStaging } from '../testo/staging';
import type { RunObserver } from '../testo/runObserver';
import type { RunSession } from './runSession';

/** One Testo process to start: what it runs, where, and who hears about it. */
export interface ProcessSpec {
  readonly session: RunSession;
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
  readonly observer: RunObserver;
}

/**
 * How a process ended: it closed its output; it could not start; or a cancel stopped reading it before it closed its
 * output, so it may still run in the container (S10 criterion 14).
 */
export type ProcessEnd = 'closed' | 'failed' | 'abandoned';

/** Runs one Testo process. */
export function runProcess(spec: ProcessSpec, token: StopToken): Promise<ProcessEnd> {
  const { session, command, observer, index } = spec;
  session.output(`> ${command.echo}`);
  observer.processStarted(index, spec.folder, { command: [command.file, ...command.args], cwd: spec.cwd });
  let exited = false;
  const exit = (code: number | null): void => {
    if (!exited) {
      exited = true;
      observer.processExited(index, code);
    }
  };
  let failed = false;
  const cannotStart = (error: unknown): void => {
    failed = true;
    const reason = error instanceof Error ? error.message : String(error);
    session.output(spec.startError(reason));
    observer.processFailed(index, reason);
  };
  let child: ChildProcessWithoutNullStreams;
  try {
    // spawn throws at once instead of emitting 'error' for some files, such as a .bat on Windows.
    child = spawn(command.file, [...command.args], {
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
      session.readLine(line);
      observer.stdout(index, line);
    }
  });
  readline.createInterface({ input: child.stderr }).on('line', (line) => {
    if (reading) {
      session.output(line);
      observer.stderr(index, line);
    }
  });
  return new Promise((resolve) => {
    const closed = new Promise<void>((resolveClosed) => {
      child.on('close', (code) => {
        if (reading) {
          session.output(`Testo exited with code ${String(code)}.`);
          // A process that failed to start still closes, with a negative errno as its code.
          exit(failed ? null : code);
        } else {
          spec.afterAbandoned?.();
        }
        resolveClosed();
      });
    });
    const cancel = token.onCancellationRequested(() => {
      const stopInContainer = spec.stopInContainer;
      if (stopInContainer === undefined) {
        child.kill();
        return;
      }
      void stopInContainer(closed).then(async (pid) => {
        child.kill();
        const result = await closeOrTimeout(closed, CANCEL_TIMEOUT_MS);
        if (result === 'timeout' && reading) {
          const message = stillRunningMessage(pid);
          session.output(message);
          void vscode.window.showWarningMessage(message);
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
      spawn(kill.file, kill.args, { cwd, stdio: 'ignore' }).on('error', () => undefined);
    } catch {
      // The client already failed to start for the process itself; ending it below is all that is left.
    }
  }
  return pid;
}
