import type { PanelState } from './model/runModel';
import { LOG_LEVELS, type LogLevel } from './model/logLevel';
import { toStatus, type TestoStatus } from './model/status';

/** What the panel's view state holds besides the run: kept by the host, so a view that was hidden gets it back. */
export interface ViewState {
  /** The pressed counter. */
  readonly filter: TestoStatus | null;
  readonly selected: string | null;
  /** The level picker's choice: the setting `testo.console.minLogLevel` (criterion 36). */
  readonly minLevel: LogLevel;
}

/** A message from the extension to the webview. */
export type HostMessage =
  /** [run] counts the runs of this window: a new number means a new run. */
  | { readonly type: 'state'; readonly run: number; readonly state: PanelState; readonly view: ViewState }
  /** The view title's Expand All and Collapse All (criterion 21). */
  | { readonly type: 'expand' | 'collapse' };

/** A message from the webview to the extension. */
export type WebviewMessage =
  | { readonly type: 'ready' }
  | { readonly type: 'filter'; readonly status: TestoStatus | null }
  | { readonly type: 'select'; readonly nodeId: string | null }
  | { readonly type: 'open'; readonly nodeId: string }
  | { readonly type: 'setLevel'; readonly level: LogLevel };

/** The message the webview posted, checked; undefined when it is not one the protocol knows. */
export function parseWebviewMessage(value: unknown): WebviewMessage | undefined {
  if (typeof value !== 'object' || value === null) {
    return undefined;
  }
  const message = value as Record<string, unknown>;
  switch (message['type']) {
    case 'ready':
      return { type: 'ready' };
    case 'filter': {
      const status = message['status'];
      if (status === null) {
        return { type: 'filter', status: null };
      }
      const known = typeof status === 'string' ? toStatus(status) : undefined;
      return known === status && known !== undefined ? { type: 'filter', status: known } : undefined;
    }
    case 'select': {
      const nodeId = message['nodeId'];
      return nodeId === null || typeof nodeId === 'string' ? { type: 'select', nodeId } : undefined;
    }
    case 'open': {
      const nodeId = message['nodeId'];
      return typeof nodeId === 'string' ? { type: 'open', nodeId } : undefined;
    }
    case 'setLevel': {
      const level = LOG_LEVELS.find((each) => each === message['level']);
      return level === undefined ? undefined : { type: 'setLevel', level };
    }
    default:
      return undefined;
  }
}
