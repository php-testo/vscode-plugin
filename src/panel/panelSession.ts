import type { RunObserver } from '../testo/runObserver';
import { DEFAULT_LOG_LEVEL, type LogLevel } from './model/logLevel';
import { RunModel, type PanelNode, type PanelState } from './model/runModel';
import { ROOT } from './model/runTree';
import { NodeTargets } from './model/nodeTarget';
import type { ReportButton } from '../testo/reportButton';
import { toolbarOf } from './model/toolbar';
import type { HostMessage, ReportAction, ToolbarCommand, ViewState, WebviewMessage } from './protocol';

/** What the session needs from one webview view: the VS Code side, or a fake in tests. */
export interface PanelSink {
  /** Whether VS Code has resolved the view: the user opened it at least once. */
  readonly resolved: boolean;
  post(message: HostMessage): void;
  /** Shows the view without taking the focus, resolving it first when it is not. */
  reveal(): void;
  /** Sets the description beside the view's title. */
  describe(text: string): void;
}

/** The two views of a run: the sidebar's Tests view (summary row and tree) and the bottom output view (spec S12). */
export interface PanelViews {
  readonly tests: PanelSink;
  readonly output: PanelSink;
}

/** What the session asks of the extension, whichever view a request came from. */
export interface PanelHost {
  /** Opens the test a node's `locationHint` and `testType` name. */
  open(locationHint: string, testType: string | undefined): void;
  /** Opens [path] at [line], counted from 1, when the file exists. */
  openFile(path: string, line: number): void;
  /** Writes the level the user picked into the user setting `testo.console.minLogLevel`. */
  storeLevel(level: LogLevel): void;
  /** The user pressed the report button of [path], or picked an entry of its menu (S5 criteria 18, 19). */
  report(path: string, action: ReportAction): void;
  /** Runs the command of a toolbar button (S12 criterion 2). */
  command(command: ToolbarCommand): void;
  /** The id of the Test Explorer item [node] reruns; undefined when it maps to none (S12 criteria 11, 14). */
  itemOf(node: PanelNode): string | undefined;
}

/** The output view's description while nothing or the root is selected (S12 criterion 18). */
const WHOLE_RUN = 'whole run';

/** Runs [task] after [delay] milliseconds. */
export type Schedule = (task: () => void, delay: number) => void;

/** At most one post per this many milliseconds while a run streams (testo-plugin's refresh rate). */
const BATCH_MS = 100;

/**
 * The panel's side in the extension host: it feeds the run model, posts one state to both views in batches and answers
 * what they ask, so a selection or a filter made in one shows in the other (S12 criteria 5, 6). It imports nothing from
 * VS Code.
 */
export class PanelSession implements RunObserver {
  private readonly model: RunModel;
  private run = 0;
  private view: ViewState = { filter: null, selected: null, minLevel: DEFAULT_LOG_LEVEL };
  private revealed = false;
  private scheduled = false;
  private description: string | undefined;
  private replay = false;
  private readonly targets: NodeTargets;

  constructor(
    private readonly host: PanelHost,
    private readonly views: PanelViews,
    private readonly schedule: Schedule = (task, delay) => setTimeout(task, delay),
    now: () => number = Date.now,
  ) {
    this.model = new RunModel(now);
    this.targets = new NodeTargets((node) => host.itemOf(node));
  }

  /**
   * A run starts with the root selected, so the output view shows the whole run (S22 criterion 4). A live run shows both
   * views at once; a replay leaves them to its first test (S22 criteria 1, 2, 6). The history sets [replay] before a
   * replay's start and clears it when a live run's reports start, which is before this call.
   */
  runStarted(folders: readonly string[]): void {
    this.run++;
    this.view = { ...this.view, filter: null, selected: ROOT };
    this.revealed = !this.replay;
    this.targets.clear();
    this.model.runStarted(folders);
    this.flush();
    if (!this.replay) {
      this.views.tests.reveal();
      this.views.output.reveal();
    }
  }

  processStarted(process: number, folder: string): void {
    this.model.processStarted(process, folder);
    this.changed();
  }

  stdout(process: number, line: string): void {
    this.model.stdout(process, line);
    if (!this.revealed && this.model.testsStarted > 0) {
      this.revealed = true;
      if (this.views.output.resolved) {
        this.views.output.reveal();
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

  /**
   * A message one of the views posted. A selection or a filter is not posted back to [from], which shows it already: an
   * echo of an older click could show for a moment after a newer one.
   */
  receive(message: WebviewMessage, from?: keyof PanelViews): void {
    switch (message.type) {
      case 'ready':
        this.flush();
        return;
      case 'filter':
        this.view = { ...this.view, filter: message.status };
        this.flush(from);
        return;
      case 'select':
        this.view = { ...this.view, selected: message.nodeId };
        this.flush(from);
        return;
      case 'setLevel':
        this.setMinLevel(message.level);
        this.host.storeLevel(message.level);
        return;
      case 'open': {
        const node = this.model.state().nodes[message.nodeId];
        if (node?.locationHint !== undefined) {
          this.host.open(node.locationHint, node.testType);
        }
        return;
      }
      case 'report':
        this.host.report(message.path, message.action);
        return;
      case 'openFile':
        this.host.openFile(message.path, message.line);
        return;
      case 'command':
        this.host.command(message.command);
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

  /** Whether the run shown is a replay, which the toolbar's Stop and Rerun Failed cannot act on (S12 criterion 3). */
  setReplay(replay: boolean): void {
    this.replay = replay;
    this.flush();
  }

  /** Selects node [nodeId] and shows the output view, resolving it when it is not (S12 criterion 7). */
  showOutput(nodeId: string): void {
    this.select(nodeId);
    this.views.output.reveal();
  }

  /** The id of the Test Explorer item node [nodeId] of the run shown reruns, if any (S12 criteria 12–14). */
  itemOfNode(nodeId: string): string | undefined {
    return this.targets.itemOf(this.model.state().nodes, nodeId);
  }

  /**
   * Test Explorer items were added or removed: the nodes' items are looked up again and posted with the next batch, so
   * the node of a deleted test file loses its run entries (S12 criterion 14).
   */
  itemsChanged(): void {
    this.targets.clear();
    this.changed();
  }

  expandAll(): void {
    this.views.tests.post({ type: 'expand' });
  }

  collapseAll(): void {
    this.views.tests.post({ type: 'collapse' });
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

  private flush(except?: keyof PanelViews): void {
    const state = this.model.state();
    const runnable = this.targets.runnable(state.nodes);
    const message: HostMessage = { type: 'state', run: this.run, state, view: this.view, runnable };
    if (except !== 'tests') {
      this.views.tests.post(message);
    }
    if (except !== 'output') {
      this.views.output.post(message);
    }
    this.views.tests.post({ type: 'toolbar', toolbar: toolbarOf(this.run, state, this.replay) });
    const selected = this.view.selected === null ? undefined : state.nodes[this.view.selected];
    const description = selected?.name ?? WHOLE_RUN;
    if (description !== this.description) {
      this.description = description;
      this.views.output.describe(description);
    }
  }
}
