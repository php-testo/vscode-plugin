/** The message of a test left without an outcome when its debug session ended the run (criterion 9). */
export const STOPPED_BY_SESSION = 'Stopped: the debug session ended';

/** A request to stop, shaped like `vscode.CancellationToken`, so the runner takes either. */
export interface StopToken {
  readonly isCancellationRequested: boolean;
  onCancellationRequested(listener: () => void): { dispose(): void };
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

/** What a debug run needs from the editor and the runner. */
export interface DebugRunHost {
  /** The user's cancel of the test run. */
  readonly cancel: StopToken;
  /** Starts the run's session; undefined when it did not start. */
  startSession(): Promise<DebugSessionHandle | undefined>;
  /** Runs the run's Testo processes one after another, starting none and killing the running one once [stop] is requested. */
  runProcesses(stop: StopToken): Promise<void>;
  /** Marks each test that started and has no outcome as errored with [message]. */
  markStopped(message: string): void;
}

/** How a debug run ended. */
export type DebugRunEnd = 'finished' | 'cancelled' | 'sessionStopped' | 'sessionFailed';

/**
 * A debug run: one session for all of the run's processes, started before the first and stopped after the last.
 * The session starting to stop ends the run like a cancel and marks the tests it interrupted; a cancel that came
 * first stays a cancel.
 */
export async function runDebug(host: DebugRunHost): Promise<DebugRunEnd> {
  if (host.cancel.isCancellationRequested) {
    return 'cancelled';
  }
  const session = await host.startSession();
  if (session === undefined) {
    return 'sessionFailed';
  }
  // VS Code tells a cancel listener added after the cancel only on the next macrotask: too late to keep a process out.
  if (cancelledDuring(host)) {
    await session.stop().catch(() => undefined);
    return 'cancelled';
  }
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

/** Whether the user cancelled while an await was pending; a function, so the compiler keeps the property unnarrowed. */
function cancelledDuring(host: DebugRunHost): boolean {
  return host.cancel.isCancellationRequested;
}

/** The tests of a run that started and have no outcome yet. */
export class StartedTests<T> {
  private readonly open = new Set<T>();

  started(test: T): void {
    this.open.add(test);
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
