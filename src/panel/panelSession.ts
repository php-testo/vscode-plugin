import type { RunObserver } from '../testo/runObserver';
import { DEFAULT_LOG_LEVEL, type LogLevel } from './model/logLevel';
import { RunModel, type PanelState } from './model/runModel';
import type { ReportButton } from '../testo/reportButton';
import type { HostMessage, ReportAction, ViewState, WebviewMessage } from './protocol';

/** What the session needs from the webview view: the VS Code side, or a fake in tests. */
export interface PanelSink {
  /** Whether VS Code has resolved the view: the user opened it at least once. */
  readonly resolved: boolean;
  post(message: HostMessage): void;
  /** Shows the view without taking the focus. */
  reveal(): void;
  /** Opens the test a node's `locationHint` and `testType` name. */
  open(locationHint: string, testType: string | undefined): void;
  /** Opens [path] at [line], counted from 1, when the file exists. */
  openFile(path: string, line: number): void;
  /** Writes the level the user picked into the user setting `testo.console.minLogLevel`. */
  storeLevel(level: LogLevel): void;
  /** The user pressed the report button of [path], or picked an entry of its menu (S5 criteria 18, 19). */
  report(path: string, action: ReportAction): void;
}

/** Runs [task] after [delay] milliseconds. */
export type Schedule = (task: () => void, delay: number) => void;

/** At most one post per this many milliseconds while a run streams (testo-plugin's refresh rate). */
const BATCH_MS = 100;

/**
 * The panel's side in the extension host: it feeds the run model, posts its state to the webview in batches and
 * answers what the webview asks. It imports nothing from VS Code.
 */
export class PanelSession implements RunObserver {
  private readonly model: RunModel;
  private run = 0;
  private view: ViewState = { filter: null, selected: null, minLevel: DEFAULT_LOG_LEVEL };
  private revealed = false;
  private scheduled = false;

  constructor(
    private readonly sink: PanelSink,
    private readonly schedule: Schedule = (task, delay) => setTimeout(task, delay),
    now: () => number = Date.now,
  ) {
    this.model = new RunModel(now);
  }

  runStarted(folders: readonly string[]): void {
    this.run++;
    this.view = { ...this.view, filter: null, selected: null };
    this.revealed = false;
    this.model.runStarted(folders);
    this.flush();
  }

  processStarted(process: number, folder: string): void {
    this.model.processStarted(process, folder);
    this.changed();
  }

  stdout(process: number, line: string): void {
    this.model.stdout(process, line);
    if (!this.revealed && this.model.testsStarted > 0) {
      this.revealed = true;
      if (this.sink.resolved) {
        this.sink.reveal();
      }
    }
    this.changed();
  }

  stderr(process: number, line: string): void {
    this.model.stderr(process, line);
    this.changed();
  }

  processFailed(process: number, message: string): void {
    this.model.processFailed(process, message);
    this.changed();
  }

  processExited(process: number, code: number | null): void {
    this.model.processExited(process, code);
    this.changed();
  }

  notice(folder: string, text: string, isError: boolean): void {
    this.model.notice(folder, text, isError);
    this.changed();
  }

  /** The report buttons of the run as they stand now (S5 criteria 15–17). */
  reports(buttons: readonly ReportButton[]): void {
    this.model.setReports(buttons);
    this.changed();
  }

  runEnded(stopped: boolean): void {
    this.model.runEnded(stopped);
    this.flush();
  }

  receive(message: WebviewMessage): void {
    switch (message.type) {
      case 'ready':
        this.flush();
        return;
      case 'filter':
        this.view = { ...this.view, filter: message.status };
        return;
      case 'select':
        this.view = { ...this.view, selected: message.nodeId };
        return;
      case 'setLevel':
        this.setMinLevel(message.level);
        this.sink.storeLevel(message.level);
        return;
      case 'open': {
        const node = this.model.state().nodes[message.nodeId];
        if (node?.locationHint !== undefined) {
          this.sink.open(node.locationHint, node.testType);
        }
        return;
      }
      case 'report':
        this.sink.report(message.path, message.action);
        return;
      case 'openFile':
        this.sink.openFile(message.path, message.line);
        return;
    }
  }

  /** The latest run as the panel shows it. */
  state(): PanelState {
    return this.model.state();
  }

  /** The level the setting holds, at start and whenever it changes. */
  setMinLevel(level: LogLevel): void {
    this.view = { ...this.view, minLevel: level };
    this.flush();
  }

  /** Selects node [nodeId], as a click in the tree does (S7 criterion 26). */
  select(nodeId: string): void {
    this.view = { ...this.view, selected: nodeId };
    this.flush();
  }

  expandAll(): void {
    this.sink.post({ type: 'expand' });
  }

  collapseAll(): void {
    this.sink.post({ type: 'collapse' });
  }

  /** Posts the state within the batch window. */
  private changed(): void {
    if (this.scheduled) {
      return;
    }
    this.scheduled = true;
    this.schedule(() => {
      this.scheduled = false;
      this.flush();
    }, BATCH_MS);
  }

  private flush(): void {
    this.sink.post({ type: 'state', run: this.run, state: this.model.state(), view: this.view });
  }
}
