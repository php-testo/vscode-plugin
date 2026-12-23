/**
 * Watches a run as it happens, for views that show more than the Test Explorer does. Processes are numbered 0, 1, 2…
 * over the whole run; folders are workspace folder paths. Every process that started gets one `processExited`.
 */
export interface RunObserver {
  /** Before any process starts: the workspace folders the run covers. */
  runStarted(folders: readonly string[]): void;
  processStarted(process: number, folder: string): void;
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
