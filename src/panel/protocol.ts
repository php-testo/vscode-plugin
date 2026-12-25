import type { PanelState } from './model/runModel';
import { LOG_LEVELS, type LogLevel } from './model/logLevel';
import { toStatus, type TestoStatus } from './model/status';
import type { ReportMenuAction } from '../testo/reportButton';
import type { ToolbarState } from './model/toolbar';

/** What the user did with a report button: pressed it, or picked a menu entry (S5 criteria 18, 19). */
export type ReportAction = 'press' | ReportMenuAction;

const REPORT_ACTIONS: readonly ReportAction[] = ['press', 'tab', 'browser', 'reveal', 'copy'];

/**
 * The commands of the Tests view's toolbar and of its split button menus, in order (S12 criterion 2, S13 criteria 4,
 * 7): the only ones a webview may ask to run.
 */
export const TOOLBAR_COMMANDS = [
  'testo.runAll.run',
  'testo.runAll.debug',
  'testo.runAll.coverage',
  'testo.runAll.mutation',
  'testo.runAll.withConfiguration',
  'testo.history.repeat',
  'testo.rerun.run',
  'testo.rerun.debug',
  'testo.rerun.coverage',
  'testo.rerun.mutation',
  'testing.reRunFailTests',
  'testing.cancelRun',
  'testo.refresh',
  'workbench.view.testing.focus',
] as const;

export type ToolbarCommand = (typeof TOOLBAR_COMMANDS)[number];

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
  /** [runnable] lists the nodes that map to a Test Explorer item, which get the run entries of their menu (S12 criterion 11). */
  | { readonly type: 'state'; readonly run: number; readonly state: PanelState; readonly view: ViewState; readonly runnable: readonly string[] }
  /** The view title's Expand All and Collapse All (criterion 21). */
  | { readonly type: 'expand' | 'collapse' }
  /** The enabled states of the Tests view's toolbar (S12 criterion 3). */
  | { readonly type: 'toolbar'; readonly toolbar: ToolbarState };

/** A message from the webview to the extension. */
export type WebviewMessage =
  | { readonly type: 'ready' }
  | { readonly type: 'filter'; readonly status: TestoStatus | null }
  | { readonly type: 'select'; readonly nodeId: string | null }
  | { readonly type: 'open'; readonly nodeId: string }
  | { readonly type: 'setLevel'; readonly level: LogLevel }
  /** A `path:N`-style reference clicked in an output tab (criterion 43); [line] counts from 1. */
  | { readonly type: 'openFile'; readonly path: string; readonly line: number }
  /** A report button of the summary row, by the path Testo announced. */
  | { readonly type: 'report'; readonly path: string; readonly action: ReportAction }
  /** A toolbar button of the Tests view. */
  | { readonly type: 'command'; readonly command: ToolbarCommand };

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
    case 'openFile': {
      const path = message['path'];
      const line = message['line'];
      const valid = typeof path === 'string' && path !== '' && typeof line === 'number' && Number.isInteger(line) && line > 0;
      return valid ? { type: 'openFile', path, line } : undefined;
    }
    case 'report': {
      const path = message['path'];
      const action = REPORT_ACTIONS.find((each) => each === message['action']);
      return typeof path === 'string' && path !== '' && action !== undefined ? { type: 'report', path, action } : undefined;
    }
    case 'command': {
      const command = TOOLBAR_COMMANDS.find((each) => each === message['command']);
      return command === undefined ? undefined : { type: 'command', command };
    }
    default:
      return undefined;
  }
}

/**
 * The node id of the context VS Code hands a command of the Tests view's node menu: the row's `data-vscode-context`
 * with the `webview` id added (S12 criteria 12–15). Undefined for any other value.
 */
export function nodeIdOf(context: unknown): string | undefined {
  if (typeof context !== 'object' || context === null) {
    return undefined;
  }
  const { webview, nodeId } = context as Record<string, unknown>;
  return webview === 'testo.results' && typeof nodeId === 'string' ? nodeId : undefined;
}
