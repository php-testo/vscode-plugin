/** The message of a test left without an outcome when its debug session ended the run (criterion 9). */
export const STOPPED_BY_SESSION = 'Stopped: the debug session ended';

/** A request to stop, shaped like `vscode.CancellationToken`, so the runner takes either. */
export interface StopToken {
  readonly isCancellationRequested: boolean;
  onCancellationRequested(listener: () => void): { dispose(): void };
}

/** A stop requested once any of [tokens] is: the caller's cancel and the Test Results one (S7 criterion 18). */
export function eitherStop(...tokens: readonly StopToken[]): StopToken {
  const either = new StopSource();
  for (const token of tokens) {
    token.onCancellationRequested(() => {
      either.stop();
    });
    if (token.isCancellationRequested) {
      either.stop();
    }
  }
  return either.token;
}

/** A stop that can be requested once; a listener added after it is told at once. */
export class StopSource {
  private requested = false;
  private readonly listeners = new Set<() => void>();

  readonly token: StopToken;

  constructor() {
    const isRequested = (): boolean => this.requested;
    this.token = {
      get isCancellationRequested(): boolean {
        return isRequested();
      },
      onCancellationRequested: (listener) => {
        if (this.requested) {
          listener();
          return { dispose: () => undefined };
        }
        this.listeners.add(listener);
        return {
          dispose: () => {
            this.listeners.delete(listener);
          },
        };
      },
    };
  }

  stop(): void {
    if (this.requested) {
      return;
    }
    this.requested = true;
    const listeners = [...this.listeners];
    this.listeners.clear();
    for (const listener of listeners) {
      listener();
    }
  }
}

/** The PHP Debug session a debug run started. */
export interface DebugSessionHandle {
  /** Calls [listener] once when the session starts stopping: a `disconnect` or `terminate`, or its end. */
  onStopping(listener: () => void): void;
  /** Stops the session; it may be gone already. */
  stop(): Promise<void>;
}

/** What `<php> --ri xdebug` told: Xdebug is loaded, it is not, or the interpreter could not be started. */
export type XdebugCheck = 'loaded' | 'missing' | 'cannotStart';

/** Lets one debug run in at a time. */
export class DebugRunLock {
  private held = false;

  /** Takes the lock; false when a debug run holds it. */
  take(): boolean {
    if (this.held) {
      return false;
    }
    this.held = true;
    return true;
  }

  release(): void {
    this.held = false;
  }
}

/** What a debug run needs from the editor and the runner. */
export interface DebugRunHost {
  /** The user's cancel of the test run. */
  readonly cancel: StopToken;
  /** The extension's lock shared by all its debug runs. */
  readonly lock: DebugRunLock;
  /** The port of the session (`testo.debug.port`). */
  readonly port: number;
  /** The run has the lock and begins: views may show it now. A run refused as busy never begins. */
  begin(): void;
  /** The PHP binary of each folder of the run, with the options and variables it runs with (spec S11, criterion 3). */
  readonly interpreters: readonly XdebugTarget[];
  /** Whether `xdebug.php-debug` is installed and enabled. */
  phpDebugInstalled(): boolean;
  checkXdebug(target: XdebugTarget): Promise<XdebugCheck>;
  /** Shows an error; [offersPhpDebug] adds a button that opens PHP Debug in the Extensions view. */
  showError(message: string, offersPhpDebug: boolean): void;
  /** Starts the run's session; undefined when it did not start. */
  startSession(): Promise<DebugSessionHandle | undefined>;
  /** Runs the run's Testo processes one after another, starting none and killing the running one once [stop] is requested. */
  runProcesses(stop: StopToken): Promise<void>;
  /** Marks each test that started and has no outcome as errored with [message]. */
  markStopped(message: string): void;
}

/** A PHP binary whose Xdebug a debug run checks: `testo.phpOptions` and `testo.env` may load it. */
export interface XdebugTarget {
  readonly php: string;
  readonly phpOptions: readonly string[];
  readonly env: Readonly<Record<string, string>>;
}

/** How a debug run ended. */
export type DebugRunEnd = 'finished' | 'cancelled' | 'sessionStopped' | 'sessionFailed' | 'checkFailed' | 'busy';

/**
 * A debug run: one session for all of the run's processes, started before the first and stopped after the last.
 * The session starting to stop ends the run like a cancel and marks the tests it interrupted; a cancel that came
 * first stays a cancel.
 */
export async function runDebug(host: DebugRunHost): Promise<DebugRunEnd> {
  if (!host.lock.take()) {
    host.showError('A Testo debug run is already in progress.', false);
    return 'busy';
  }
  try {
    host.begin();
    return await checkedRun(host);
  } finally {
    host.lock.release();
  }
}

async function checkedRun(host: DebugRunHost): Promise<DebugRunEnd> {
  // A function, not the property: the checks below await, and the user may cancel meanwhile.
  const cancelled = (): boolean => host.cancel.isCancellationRequested;
  if (cancelled()) {
    return 'cancelled';
  }
  if (!host.phpDebugInstalled()) {
    host.showError('Debugging Testo tests needs the PHP Debug extension (xdebug.php-debug). Install or enable it.', true);
    return 'checkFailed';
  }
  const targets = new Map(host.interpreters.map((target) => [JSON.stringify([target.php, target.phpOptions, target.env]), target]));
  for (const target of targets.values()) {
    const problem = xdebugProblem(target.php, await host.checkXdebug(target));
    if (problem !== undefined) {
      host.showError(problem, false);
      return 'checkFailed';
    }
  }
  if (cancelled()) {
    return 'cancelled';
  }
  const session = await host.startSession();
  if (session === undefined) {
    host.showError(
      `The PHP Debug session could not listen on port ${String(host.port)}. Close the program that uses it or set testo.debug.port to a free port.`,
      false,
    );
    return 'sessionFailed';
  }
  // VS Code tells a cancel listener added after the cancel only on the next macrotask: too late to keep a process out.
  if (cancelled()) {
    await session.stop().catch(() => undefined);
    return 'cancelled';
  }
  return runUnder(host, session);
}

function xdebugProblem(php: string, check: XdebugCheck): string | undefined {
  switch (check) {
    case 'loaded':
      return undefined;
    case 'missing':
      return `Xdebug is not loaded in ${php}.`;
    case 'cannotStart':
      return `Could not start ${php}. Set testo.php to the PHP interpreter.`;
  }
}

async function runUnder(host: DebugRunHost, session: DebugSessionHandle): Promise<DebugRunEnd> {
  const stop = new StopSource();
  let end: 'cancelled' | 'sessionStopped' | undefined;
  let over = false;
  const ending = (reason: 'cancelled' | 'sessionStopped') => () => {
    if (!over) {
      end ??= reason;
      stop.stop();
    }
  };
  const cancel = host.cancel.onCancellationRequested(ending('cancelled'));
  session.onStopping(ending('sessionStopped'));
  try {
    await host.runProcesses(stop.token);
  } finally {
    over = true;
    cancel.dispose();
    await session.stop().catch(() => undefined);
  }
  if (end === 'sessionStopped') {
    host.markStopped(STOPPED_BY_SESSION);
  }
  return end ?? 'finished';
}

/** The tests of a run that started and have no outcome yet. */
export class StartedTests<T> {
  private readonly open = new Set<T>();
  private readonly ever = new Set<T>();

  started(test: T): void {
    this.open.add(test);
    this.ever.add(test);
  }

  /** Every test that started in the run, once each, in the order of its first start. */
  all(): T[] {
    return [...this.ever];
  }

  finished(test: T): void {
    this.open.delete(test);
  }

  pending(): T[] {
    return [...this.open];
  }
}

/** Whether a Debug Adapter Protocol message sent to the adapter asks the session to stop (`disconnect`, `terminate`). */
export function isStopRequest(message: unknown): boolean {
  if (typeof message !== 'object' || message === null) {
    return false;
  }
  const { type, command } = message as { type?: unknown; command?: unknown };
  return type === 'request' && (command === 'disconnect' || command === 'terminate');
}
