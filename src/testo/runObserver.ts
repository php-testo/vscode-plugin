/**
 * Watches a run as it happens, for views that show more than the Test Explorer does. Processes are numbered 0, 1, 2…
 * over the whole run; folders are workspace folder paths. Every process that started gets one `processExited`.
 */
export interface RunObserver {
  /** Before any process starts: the workspace folders the run covers. */
  runStarted(folders: readonly string[]): void;
  /** Process [process] of workspace folder [folder] starts; [launch] is its command line and working directory. */
  processStarted(process: number, folder: string, launch?: ProcessLaunch): void;
  /** Every line Testo writes to stdout, service messages included. */
  stdout(process: number, line: string): void;
  stderr(process: number, line: string): void;
  /** The process could not be started (spawn threw, or the child emitted 'error'); `processExited` follows with a null code. */
  processFailed(process: number, message: string): void;
  processExited(process: number, code: number | null): void;
  /** A message of the extension about a folder, such as Testo not being found (an error) or a skipped path. */
  notice(folder: string, text: string, isError: boolean): void;
  /** After the last process; `stopped` when the run was cancelled. */
  runEnded(stopped: boolean): void;
}

/** How a Testo process was started: its whole command line, the interpreter first, and its working directory. */
export interface ProcessLaunch {
  readonly command: readonly string[];
  /** On the host. */
  readonly cwd: string;
  /** Set when the folder runs under `testo.commandPrefix` or `testo.pathMappings`. */
  readonly container?: ContainerLaunch;
}

/** What a run records of a process under a prefix or mappings (S10 criterion 24). */
export interface ContainerLaunch {
  /** `testo.commandPrefix` as set, `${containerCwd}` unreplaced; empty with mappings only. */
  readonly prefix: readonly string[];
  /** `testo.pathMappings` as applied, the shape of `PathMapping`; the webview build has no `node:path`, so no import. */
  readonly mappings: readonly { readonly host: string; readonly container: string }[];
  /** The command line as the run's output echoes it (S10 criterion 8). */
  readonly echo: string;
  /** The working directory as the container sees it. */
  readonly cwd: string;
}

/** One observer that gives each event to every one of [observers] at that moment, in their order. */
export function fanOut(observers: readonly RunObserver[]): RunObserver {
  const each = (call: (observer: RunObserver) => void): void => {
    for (const observer of observers) {
      call(observer);
    }
  };
  return {
    runStarted: (folders) => {
      each((observer) => {
        observer.runStarted(folders);
      });
    },
    processStarted: (process, folder, launch) => {
      each((observer) => {
        observer.processStarted(process, folder, launch);
      });
    },
    stdout: (process, line) => {
      each((observer) => {
        observer.stdout(process, line);
      });
    },
    stderr: (process, line) => {
      each((observer) => {
        observer.stderr(process, line);
      });
    },
    processFailed: (process, message) => {
      each((observer) => {
        observer.processFailed(process, message);
      });
    },
    processExited: (process, code) => {
      each((observer) => {
        observer.processExited(process, code);
      });
    },
    notice: (folder, text, isError) => {
      each((observer) => {
        observer.notice(folder, text, isError);
      });
    },
    runEnded: (stopped) => {
      each((observer) => {
        observer.runEnded(stopped);
      });
    },
  };
}

/** The observer of a runner that has none. */
export const silentObserver: RunObserver = {
  runStarted: () => undefined,
  processStarted: () => undefined,
  stdout: () => undefined,
  stderr: () => undefined,
  processFailed: () => undefined,
  processExited: () => undefined,
  notice: () => undefined,
  runEnded: () => undefined,
};
