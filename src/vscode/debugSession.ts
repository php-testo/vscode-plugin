import * as vscode from 'vscode';
import { PHP_DEBUG_EXTENSION, type DebugSessionConfiguration } from '../testo/debugLaunch';
import { isStopRequest, type DebugSessionHandle } from '../testo/debugRun';

/**
 * Starts the PHP Debug session of a debug run and finds it by its `testoRunId`, since `startDebugging` returns only a
 * boolean. Undefined when VS Code reports that it did not start.
 */
export async function startDebugSession(
  configuration: DebugSessionConfiguration,
  run: vscode.TestRun,
): Promise<DebugSessionHandle | undefined> {
  const ours = (session: vscode.DebugSession): boolean =>
    (session.configuration as { testoRunId?: unknown }).testoRunId === configuration.testoRunId;
  let found: vscode.DebugSession | undefined;
  let stopping = false;
  let listeners: (() => void)[] = [];
  const startStopping = (): void => {
    if (stopping) {
      return;
    }
    stopping = true;
    const waiting = listeners;
    listeners = [];
    for (const listener of waiting) {
      listener();
    }
  };
  const subscriptions = [
    vscode.debug.onDidStartDebugSession((session) => {
      if (ours(session)) {
        found = session;
      }
    }),
    vscode.debug.onDidTerminateDebugSession((session) => {
      if (ours(session)) {
        startStopping();
      }
    }),
    vscode.debug.registerDebugAdapterTrackerFactory(configuration.type, {
      createDebugAdapterTracker: (session) =>
        ours(session)
          ? {
              onWillReceiveMessage: (message: unknown) => {
                if (isStopRequest(message)) {
                  startStopping();
                }
              },
              onExit: startStopping,
            }
          : undefined,
    }),
  ];
  const release = (): void => {
    for (const subscription of subscriptions) {
      subscription.dispose();
    }
  };
  const started = await vscode.debug
    .startDebugging(undefined, { ...configuration }, { testRun: run, suppressSaveBeforeStart: true })
    .then(
      (value) => value,
      () => false,
    );
  const session = found;
  if (!started || session === undefined) {
    release();
    if (session !== undefined) {
      await vscode.debug.stopDebugging(session);
    }
    return undefined;
  }
  return {
    onStopping: (listener) => {
      if (stopping) {
        listener();
      } else {
        listeners.push(listener);
      }
    },
    stop: async () => {
      release();
      await vscode.debug.stopDebugging(session);
    },
  };
}

/** Whether PHP Debug is installed and enabled: VS Code hands out no disabled extension. */
export function phpDebugInstalled(): boolean {
  return vscode.extensions.getExtension(PHP_DEBUG_EXTENSION) !== undefined;
}

/** Shows an error of a debug run; [offersPhpDebug] adds a button that opens PHP Debug in the Extensions view. */
export function showDebugError(message: string, offersPhpDebug: boolean): void {
  const button = 'Show PHP Debug';
  void vscode.window.showErrorMessage(message, ...(offersPhpDebug ? [button] : [])).then((picked) => {
    if (picked === button) {
      void vscode.commands.executeCommand('extension.open', PHP_DEBUG_EXTENSION);
    }
  });
}
