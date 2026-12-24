import { describe, expect, it } from 'vitest';
import {
  DebugRunLock,
  eitherStop,
  isStopRequest,
  runDebug,
  StartedTests,
  StopSource,
  STOPPED_BY_SESSION,
  type DebugRunHost,
  type DebugSessionHandle,
  type StopToken,
  type XdebugCheck,
  type XdebugTarget,
} from '../../src/testo/debugRun';

const target = (php: string): XdebugTarget => ({ php, phpOptions: [], env: {} });

/** A PHP Debug session the test drives by hand. */
class FakeSession implements DebugSessionHandle {
  stopped = 0;
  private listeners: (() => void)[] = [];

  onStopping(listener: () => void): void {
    this.listeners.push(listener);
  }

  /** The session starts stopping, as on Stop in the debug toolbar. */
  startStopping(): void {
    const listeners = this.listeners;
    this.listeners = [];
    for (const listener of listeners) {
      listener();
    }
  }

  stop(): Promise<void> {
    this.stopped++;
    return Promise.resolve();
  }
}

/** A cancel like VS Code's: a listener added after the cancel is told on the next macrotask (`shortcutEvent`). */
class VsCodeLikeCancel {
  private cancelled = false;
  private listeners: (() => void)[] = [];

  readonly token: StopToken = {
    isCancellationRequested: false,
    onCancellationRequested: (listener) => {
      if (this.cancelled) {
        const handle = setTimeout(listener, 0);
        return {
          dispose: () => {
            clearTimeout(handle);
          },
        };
      }
      this.listeners.push(listener);
      return {
        dispose: () => {
          this.listeners = this.listeners.filter((other) => other !== listener);
        },
      };
    },
  };

  stop(): void {
    this.cancelled = true;
    (this.token as { isCancellationRequested: boolean }).isCancellationRequested = true;
    const listeners = this.listeners;
    this.listeners = [];
    for (const listener of listeners) {
      listener();
    }
  }
}

/** One fake Testo process: it runs until the test lets it exit, or until it is killed. */
interface FakeProcess {
  killed: boolean;
  exit(): void;
}

/** A host whose processes and session the test controls; `log` records the order of what happened. */
class FakeHost implements DebugRunHost {
  readonly log: string[] = [];
  readonly processes: FakeProcess[] = [];
  readonly cancelSource = new VsCodeLikeCancel();
  readonly cancel: StopToken = this.cancelSource.token;
  marked: string | undefined;
  readonly errors: { message: string; offersPhpDebug: boolean }[] = [];
  port = 9003;
  lock = new DebugRunLock();
  phpDebug = true;
  interpreters: readonly XdebugTarget[] = [target('php')];
  xdebug: Record<string, XdebugCheck> = {};
  readonly checked: string[] = [];
  /** Called when a process starts, so a test can act while it runs. */
  onProcess: (process: FakeProcess, index: number) => void = (process) => {
    process.exit();
  };

  constructor(
    readonly session: FakeSession | undefined,
    private readonly processCount: number,
  ) {}

  begin(): void {
    this.log.push('begin');
  }

  phpDebugInstalled(): boolean {
    return this.phpDebug;
  }

  checkXdebug({ php }: XdebugTarget): Promise<XdebugCheck> {
    this.checked.push(php);
    return Promise.resolve(this.xdebug[php] ?? 'loaded');
  }

  showError(message: string, offersPhpDebug: boolean): void {
    this.errors.push({ message, offersPhpDebug });
  }

  startSession(): Promise<DebugSessionHandle | undefined> {
    this.log.push('session');
    return Promise.resolve(this.session);
  }

  /** Runs the processes one after another, as the runner does: none after a stop, a kill on a stop. */
  async runProcesses(stop: StopToken): Promise<void> {
    for (let index = 0; index < this.processCount; index++) {
      if (stop.isCancellationRequested) {
        return;
      }
      this.log.push(`process ${String(index)}`);
      await new Promise<void>((resolve) => {
        let alive = true;
        const process: FakeProcess = {
          killed: false,
          exit: () => {
            alive = false;
            listener.dispose();
            resolve();
          },
        };
        const listener = stop.onCancellationRequested(() => {
          if (alive) {
            process.killed = true;
            this.log.push(`kill ${String(index)}`);
            resolve();
          }
        });
        this.processes.push(process);
        this.onProcess(process, index);
      });
    }
  }

  markStopped(message: string): void {
    this.marked = message;
  }
}

describe('runDebug', () => {
  it('starts the session before the first process and stops it after the last', async () => {
    const session = new FakeSession();
    const host = new FakeHost(session, 1);
    expect(await runDebug(host)).toBe('finished');
    expect(host.log).toEqual(['begin', 'session', 'process 0']);
    expect(session.stopped).toBe(1);
    expect(host.marked).toBeUndefined();
  });

  it('runs every process of the run, in one folder or several, under its one session', async () => {
    const session = new FakeSession();
    const host = new FakeHost(session, 3);
    expect(await runDebug(host)).toBe('finished');
    expect(host.log).toEqual(['begin', 'session', 'process 0', 'process 1', 'process 2']);
    expect(session.stopped).toBe(1);
  });

  it('stops the session after a run that started no process', async () => {
    const session = new FakeSession();
    const host = new FakeHost(session, 0);
    expect(await runDebug(host)).toBe('finished');
    expect(session.stopped).toBe(1);
  });

  it('starts neither a session nor a process for a run cancelled before it began', async () => {
    const host = new FakeHost(new FakeSession(), 1);
    host.cancelSource.stop();
    expect(await runDebug(host)).toBe('cancelled');
    expect(host.log).toEqual(['begin']);
  });

  it('starts no process for a run cancelled while its session started, and stops the session', async () => {
    const session = new FakeSession();
    const host = new FakeHost(session, 1);
    const start = host.startSession.bind(host);
    host.startSession = () => {
      host.cancelSource.stop();
      return start();
    };
    expect(await runDebug(host)).toBe('cancelled');
    expect(host.log).toEqual(['begin', 'session']);
    expect(session.stopped).toBe(1);
  });

  it('starts no process when the session did not start', async () => {
    const host = new FakeHost(undefined, 2);
    expect(await runDebug(host)).toBe('sessionFailed');
    expect(host.log).toEqual(['begin', 'session']);
  });

  it('kills the process and stops the session on a cancel, without marking tests', async () => {
    const session = new FakeSession();
    const host = new FakeHost(session, 2);
    host.onProcess = () => {
      host.cancelSource.stop();
    };
    expect(await runDebug(host)).toBe('cancelled');
    expect(host.log).toEqual(['begin', 'session', 'process 0', 'kill 0']);
    expect(session.stopped).toBe(1);
    expect(host.marked).toBeUndefined();
  });

  it('keeps a cancel when the session ends after it', async () => {
    const session = new FakeSession();
    const host = new FakeHost(session, 1);
    host.onProcess = () => {
      host.cancelSource.stop();
      session.startStopping();
    };
    expect(await runDebug(host)).toBe('cancelled');
    expect(host.marked).toBeUndefined();
  });

  it('starts no further process once the session starts stopping between two', async () => {
    const session = new FakeSession();
    const host = new FakeHost(session, 2);
    host.onProcess = (process) => {
      process.exit();
      session.startStopping();
    };
    expect(await runDebug(host)).toBe('sessionStopped');
    expect(host.log).toEqual(['begin', 'session', 'process 0']);
    expect(host.marked).toBe(STOPPED_BY_SESSION);
  });

  it('kills the running process when the session starts stopping and marks its started tests', async () => {
    const session = new FakeSession();
    const host = new FakeHost(session, 2);
    host.onProcess = () => {
      session.startStopping();
    };
    expect(await runDebug(host)).toBe('sessionStopped');
    expect(host.log).toEqual(['begin', 'session', 'process 0', 'kill 0']);
    expect(host.marked).toBe('Stopped: the debug session ended');
    expect(session.stopped).toBe(1);
  });

  it('marks the tests when the process exits before the session-end event', async () => {
    const session = new FakeSession();
    const host = new FakeHost(session, 1);
    host.onProcess = (process) => {
      process.exit();
      session.startStopping();
    };
    expect(await runDebug(host)).toBe('sessionStopped');
    expect(host.marked).toBe(STOPPED_BY_SESSION);
  });

  it('ignores the session ending after the run is over', async () => {
    const session = new FakeSession();
    const host = new FakeHost(session, 1);
    expect(await runDebug(host)).toBe('finished');
    session.startStopping();
    expect(host.marked).toBeUndefined();
  });

  it('does not fail when stopping a session that is gone already', async () => {
    const session = new FakeSession();
    session.stop = () => Promise.reject(new Error('no such session'));
    const host = new FakeHost(session, 1);
    expect(await runDebug(host)).toBe('finished');
  });
});

describe('StopSource', () => {
  it('tells each listener once and tells late listeners at once', () => {
    const source = new StopSource();
    const heard: string[] = [];
    source.token.onCancellationRequested(() => heard.push('early'));
    const removed = source.token.onCancellationRequested(() => heard.push('removed'));
    removed.dispose();
    source.stop();
    source.stop();
    source.token.onCancellationRequested(() => heard.push('late'));
    expect(source.token.isCancellationRequested).toBe(true);
    expect(heard).toEqual(['early', 'late']);
  });
});

describe('StartedTests', () => {
  it('lists the tests that started and have no outcome', () => {
    const tests = new StartedTests<string>();
    tests.started('a');
    tests.started('b');
    tests.started('c');
    tests.finished('b');
    tests.finished('x');
    expect(tests.pending()).toEqual(['a', 'c']);
  });

  it('lists every test that started, finished or not, once each in start order (S7 criterion 4)', () => {
    const tests = new StartedTests<string>();
    tests.started('a');
    tests.started('b');
    tests.finished('a');
    tests.started('a');
    expect(tests.all()).toEqual(['a', 'b']);
  });
});

describe('isStopRequest', () => {
  it.each([
    [{ type: 'request', command: 'disconnect', seq: 7 }, true],
    [{ type: 'request', command: 'terminate', seq: 8 }, true],
    [{ type: 'request', command: 'continue', seq: 9 }, false],
    [{ type: 'response', command: 'disconnect', seq: 10 }, false],
    ['disconnect', false],
    [null, false],
    [undefined, false],
  ])('reads %j as a stop: %s', (message, stop) => {
    expect(isStopRequest(message)).toBe(stop);
  });
});

describe('runDebug checks before a run', () => {
  it('names PHP Debug and offers to open it when it is missing, starting nothing', async () => {
    const host = new FakeHost(new FakeSession(), 1);
    host.phpDebug = false;
    expect(await runDebug(host)).toBe('checkFailed');
    expect(host.errors).toEqual([
      {
        message: 'Debugging Testo tests needs the PHP Debug extension (xdebug.php-debug). Install or enable it.',
        offersPhpDebug: true,
      },
    ]);
    expect(host.log).toEqual(['begin']);
    expect(host.checked).toEqual([]);
  });

  it('checks Xdebug once per distinct interpreter before the session', async () => {
    const host = new FakeHost(new FakeSession(), 1);
    host.interpreters = [target('php'), target('/usr/bin/php8.4'), target('php')];
    expect(await runDebug(host)).toBe('finished');
    expect(host.checked).toEqual(['php', '/usr/bin/php8.4']);
    expect(host.errors).toEqual([]);
  });

  it('names the interpreter without Xdebug and starts nothing', async () => {
    const host = new FakeHost(new FakeSession(), 1);
    host.interpreters = [target('php'), target('C:\\php\\php.exe')];
    host.xdebug = { 'C:\\php\\php.exe': 'missing' };
    expect(await runDebug(host)).toBe('checkFailed');
    expect(host.errors).toEqual([{ message: 'Xdebug is not loaded in C:\\php\\php.exe.', offersPhpDebug: false }]);
    expect(host.log).toEqual(['begin']);
  });

  it('names an interpreter that cannot be started and starts nothing', async () => {
    const host = new FakeHost(new FakeSession(), 1);
    host.interpreters = [target('php8')];
    host.xdebug = { php8: 'cannotStart' };
    expect(await runDebug(host)).toBe('checkFailed');
    expect(host.errors).toEqual([
      { message: 'Could not start php8. Set testo.php to the PHP interpreter.', offersPhpDebug: false },
    ]);
    expect(host.log).toEqual(['begin']);
  });

  it('names the port and the setting when the session does not start', async () => {
    const host = new FakeHost(undefined, 1);
    host.port = 9100;
    expect(await runDebug(host)).toBe('sessionFailed');
    expect(host.errors).toEqual([
      {
        message:
          'The PHP Debug session could not listen on port 9100. Close the program that uses it or set testo.debug.port to a free port.',
        offersPhpDebug: false,
      },
    ]);
    expect(host.log).toEqual(['begin', 'session']);
  });

  it('refuses a second debug run while one is in progress, and takes the next after it', async () => {
    const lock = new DebugRunLock();
    const session = new FakeSession();
    const first = new FakeHost(session, 1);
    first.lock = lock;
    const second = new FakeHost(new FakeSession(), 1);
    second.lock = lock;
    let refused: Promise<string> | undefined;
    first.onProcess = (process) => {
      refused = runDebug(second);
      process.exit();
    };
    expect(await runDebug(first)).toBe('finished');
    expect(await refused).toBe('busy');
    expect(second.errors).toEqual([{ message: 'A Testo debug run is already in progress.', offersPhpDebug: false }]);
    expect(second.log).toEqual([]);
    const third = new FakeHost(new FakeSession(), 1);
    third.lock = lock;
    expect(await runDebug(third)).toBe('finished');
  });

  it('never begins a run refused as busy, so views keep the run in progress', async () => {
    const lock = new DebugRunLock();
    expect(lock.take()).toBe(true);
    const refused = new FakeHost(new FakeSession(), 1);
    refused.lock = lock;
    expect(await runDebug(refused)).toBe('busy');
    expect(refused.log).toEqual([]);
  });

  it('lets the next debug run in after a run whose checks failed', async () => {
    const lock = new DebugRunLock();
    const failing = new FakeHost(new FakeSession(), 1);
    failing.lock = lock;
    failing.phpDebug = false;
    expect(await runDebug(failing)).toBe('checkFailed');
    const next = new FakeHost(new FakeSession(), 1);
    next.lock = lock;
    expect(await runDebug(next)).toBe('finished');
  });
});

describe('runDebug checks Xdebug as the run starts PHP (spec S11, criterion 3)', () => {
  it('checks one binary once per distinct set of options and variables', async () => {
    const host = new FakeHost(new FakeSession(), 1);
    const loaded = { php: 'php', phpOptions: ['-dzend_extension=xdebug'], env: {} };
    const seen: XdebugTarget[] = [];
    host.interpreters = [target('php'), loaded, { ...loaded }];
    host.checkXdebug = (checked) => {
      seen.push(checked);
      return Promise.resolve('loaded');
    };
    expect(await runDebug(host)).toBe('finished');
    expect(seen).toEqual([target('php'), loaded]);
  });
});

describe('runDebug cancelled during the checks', () => {
  it('starts no session when the user cancels while Xdebug is checked', async () => {
    const host = new FakeHost(new FakeSession(), 1);
    const check = host.checkXdebug.bind(host);
    host.checkXdebug = (checked) => {
      host.cancelSource.stop();
      return check(checked);
    };
    expect(await runDebug(host)).toBe('cancelled');
    expect(host.log).toEqual(['begin']);
  });
});

describe('eitherStop (S7 criterion 18)', () => {
  it('is requested once either token is, and tells its listeners once', () => {
    const caller = new StopSource();
    const testRun = new StopSource();
    const either = eitherStop(caller.token, testRun.token);
    let heard = 0;
    either.onCancellationRequested(() => heard++);

    expect(either.isCancellationRequested).toBe(false);
    testRun.stop();
    caller.stop();

    expect(either.isCancellationRequested).toBe(true);
    expect(heard).toBe(1);
  });
});
