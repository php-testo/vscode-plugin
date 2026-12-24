import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import * as readline from 'node:readline';
import type { StopToken } from '../testo/debugRun';
import type { RunObserver } from './runObserver';
import type { RunSession } from './runSession';
import type { TestoSettings } from './settings';

/** One Testo process to start: what it runs, where, and who hears about it. */
export interface ProcessSpec {
  readonly session: RunSession;
  readonly settings: TestoSettings;
  readonly phpArguments: readonly string[];
  /** The child's whole environment; absent: the extension's own is inherited. */
  readonly environment?: Readonly<Record<string, string | undefined>>;
  readonly cwd: string;
  readonly folder: string;
  readonly index: number;
  readonly observer: RunObserver;
}

/** Runs one Testo process; settles with false when PHP could not start. */
export function runProcess(spec: ProcessSpec, token: StopToken): Promise<boolean> {
  const { session, settings, observer, index } = spec;
  session.output(`> ${[settings.php, ...spec.phpArguments].join(' ')}`);
  observer.processStarted(index, spec.folder);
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
    session.output(`Could not start ${settings.php}: ${reason}. Set testo.php to the PHP interpreter.`);
    observer.processFailed(index, reason);
  };
  let child: ChildProcessWithoutNullStreams;
  try {
    // spawn throws at once instead of emitting 'error' for some files, such as a .bat on Windows.
    child = spawn(settings.php, spec.phpArguments, {
      cwd: spec.cwd,
      ...(spec.environment === undefined ? {} : { env: spec.environment }),
    });
  } catch (error) {
    cannotStart(error);
    exit(null);
    return Promise.resolve(false);
  }
  const cancel = token.onCancellationRequested(() => child.kill());
  readline.createInterface({ input: child.stdout }).on('line', (line) => {
    session.readLine(line);
    observer.stdout(index, line);
  });
  readline.createInterface({ input: child.stderr }).on('line', (line) => {
    session.output(line);
    observer.stderr(index, line);
  });
  return new Promise((resolve) => {
    child.on('error', cannotStart);
    child.on('close', (code) => {
      cancel.dispose();
      session.output(`Testo exited with code ${String(code)}.`);
      // A process that failed to start still closes, with a negative errno as its code.
      exit(failed ? null : code);
      resolve(!failed);
    });
  });
}
