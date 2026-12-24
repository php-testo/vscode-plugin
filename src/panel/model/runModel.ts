import { parseServiceMessage, type ServiceMessage } from '../../teamcity/serviceMessage';
import type { ReportButton } from '../../testo/reportButton';
import { NODE_MESSAGES } from '../../testo/runReader';
import type { RunObserver } from '../../vscode/runObserver';
import { DiscardedOutput, OutputLog, type ChannelHints, type OutputChunk } from './outputLog';
import { ROOT, RunTree, type PanelNode } from './runTree';
import { TESTO_STATUSES, toStatus, type TestoStatus } from './status';
import { formatElapsed, RunTimings, timeTooltip, totalTooltip, type TooltipLine } from './timings';

export type { PanelNode } from './runTree';
export type { OutputChunk } from './outputLog';

export interface Counter {
  readonly status: TestoStatus;
  readonly count: number;
}

/** The icon the ring turns into when the run ends. */
export type Verdict = 'success' | 'failure' | 'successCancelled' | 'failureCancelled';

/** What the panel shows, as plain data that can be posted to the webview. */
export interface PanelState {
  readonly root: { readonly children: readonly string[] };
  readonly nodes: Readonly<Record<string, PanelNode>>;
  readonly counters: readonly Counter[];
  readonly progress: { readonly finished: number; readonly total: number };
  /** Why a folder or a process could not run, in order (criterion 7). */
  readonly runErrors: readonly string[];
  /** Undefined while the run goes on. */
  readonly verdict?: Verdict;
  /** The time cell and its tooltip (criteria 12, 13). */
  readonly time: { readonly text: string; readonly tooltip: readonly TooltipLine[] };
  /** The total's tooltip (criterion 14). */
  readonly totalTooltip: string;
  /** Every output message of the run, in arrival order. */
  readonly output: readonly OutputChunk[];
  /** The `icon=` and `color=` hints by channel. */
  readonly channelHints: Readonly<Record<string, ChannelHints>>;
  /** The report buttons at the end of the summary row (S5 criteria 15–19). */
  readonly reports: readonly ReportButton[];
}

const PROBLEMS: ReadonlySet<TestoStatus> = new Set(['failed', 'error', 'aborted']);

/**
 * The latest run, built from the raw lines of each Testo process. The extension host owns it and posts its
 * {@link PanelState} to the webview; it imports nothing from VS Code.
 */
export class RunModel implements RunObserver {
  private tree = new RunTree();
  private testCount = 0;
  private processes = 0;
  /** Why a folder or a process could not run: Testo not found, a failed spawn. */
  private runErrors: string[] = [];
  private exitCodes: (number | null)[] = [];
  private ended: { stopped: boolean } | undefined;
  /** The node each process's top-level suites hang under: the root, or its folder's group. */
  private tops: string[] = [];
  private groupFolders = false;
  private timings = new RunTimings();
  private log: OutputLog;
  /** What closed a test before its testFinished, for a Testo that sends no `status` (0.10.39). */
  private verdicts = new Map<string, TestoStatus>();
  /** The sum of the `assertions` attributes; undefined while none arrived. */
  private assertions: number | undefined;

  private started = 0;
  /** The processes that sent a node message without a node id: their service messages are read no more (39). */
  private gated = new Set<number>();
  private reportButtons: readonly ReportButton[] = [];

  /**
   * [now] reads the clock in milliseconds; tests pass their own. Without [options] `keepOutput`, the model keeps no
   * output and only counts and judges the run (S7 criterion 3).
   */
  constructor(
    private readonly now: () => number = Date.now,
    private readonly options: { readonly keepOutput: boolean } = { keepOutput: true },
  ) {
    this.log = this.newLog();
  }

  private newLog(): OutputLog {
    return this.options.keepOutput ? new OutputLog() : new DiscardedOutput();
  }

  /** How many `testStarted` messages this run has read. */
  get testsStarted(): number {
    return this.started;
  }

  /** Starts a new run over [folders], dropping the previous one. */
  runStarted(folders: readonly string[]): void {
    this.tree = new RunTree();
    this.timings = new RunTimings();
    this.log = this.newLog();
    this.verdicts = new Map();
    this.assertions = undefined;
    this.started = 0;
    this.gated = new Set();
    this.reportButtons = [];
    this.testCount = 0;
    this.processes = 0;
    this.runErrors = [];
    this.exitCodes = [];
    this.ended = undefined;
    this.tops = [];
    this.groupFolders = folders.length > 1;
    if (this.groupFolders) {
      for (const folder of folders) {
        this.tree.add({ id: folderId(folder), parent: ROOT, name: baseName(folder), isSuite: true, isFolder: true });
      }
    }
  }

  processStarted(process: number, folder: string): void {
    this.processes++;
    this.tops[process] = this.groupFolders ? folderId(folder) : ROOT;
    this.timings.noteStart(this.now());
  }

  /** A line Testo process [process] wrote to stdout. */
  stdout(process: number, line: string): void {
    const message = parseServiceMessage(line);
    if (message === undefined) {
      this.log.processLine(line, false);
    } else {
      this.read(process, message);
    }
  }

  /** A line Testo process [process] wrote to stderr: Output, as stderr (criterion 28). */
  stderr(_process: number, line: string): void {
    this.log.processLine(line, true);
  }

  processFailed(_process: number, message: string): void {
    this.runErrors.push(message);
    this.log.runError(message);
  }

  processExited(process: number, code: number | null): void {
    this.exitCodes[process] = code;
  }

  /** A message of the runner about a folder; [isError] when the folder could not run, as with Testo not found. */
  notice(_folder: string, text: string, isError: boolean): void {
    if (isError) {
      this.runErrors.push(text);
      this.log.runError(text);
    }
  }

  /** Settles the tests still open: `cancelled` after a stop (criterion 8), `aborted` otherwise (8a). */
  runEnded(stopped: boolean): void {
    this.tree.settleUnfinished(stopped ? 'cancelled' : 'aborted');
    this.ended = { stopped };
    this.timings.noteEnd(this.now());
  }

  /** The report buttons of this run, as they stand now. */
  setReports(buttons: readonly ReportButton[]): void {
    this.reportButtons = buttons;
  }

  state(): PanelState {
    const verdict = this.verdict();
    const progress = this.progress();
    const spans = this.timings.snapshot(this.now());
    return {
      root: { children: [...this.tree.rootIds()] },
      nodes: this.tree.snapshot(),
      counters: this.counters(),
      progress,
      runErrors: [...this.runErrors],
      ...(verdict === undefined ? {} : { verdict }),
      time: { text: formatElapsed(spans.totalMs), tooltip: timeTooltip(spans) },
      totalTooltip: totalTooltip(progress.finished, progress.total, this.assertions),
      output: this.log.snapshot(),
      channelHints: this.log.channelHints(),
      reports: this.reportButtons,
    };
  }

  private read(process: number, message: ServiceMessage): void {
    if (this.gated.has(process)) {
      return;
    }
    const attributes = message.attributes;
    switch (message.name) {
      case 'testCount':
        this.testCount += Number(attributes['count'] ?? 0) || 0;
        return;
      case 'message':
        this.log.standalone(attributes);
        return;
      case 'buildProblem':
        this.log.buildProblem(attributes);
        return;
    }
    const nodeId = attributes['nodeId'];
    if (nodeId === undefined) {
      if (NODE_MESSAGES.has(message.name)) {
        this.gated.add(process);
      }
      return;
    }
    const id = `${String(process)}:${nodeId}`;
    switch (message.name) {
      case 'testSuiteStarted':
      case 'testStarted':
        this.tree.add({
          id,
          parent: this.parentId(process, attributes['parentNodeId']),
          name: attributes['name'] ?? '',
          isSuite: message.name === 'testSuiteStarted',
          ...optional('description', attributes['metainfo']),
          ...optional('locationHint', attributes['locationHint']),
          ...optional('testType', attributes['testType']),
        });
        if (message.name === 'testStarted') {
          this.started++;
          this.timings.noteTestStarted(this.now());
        }
        return;
      case 'testFinished':
        this.finishTest(id, attributes);
        return;
      case 'testStdOut':
      case 'testStdErr':
        this.log.std(id, attributes);
        return;
      case 'testFailed':
        this.verdicts.set(id, 'failed');
        this.log.failed(id, attributes);
        return;
      case 'testIgnored':
        this.verdicts.set(id, 'skipped');
        return;
      case 'testSuiteFinished':
        this.tree.finish(id, toStatus(attributes['status']), undefined);
        return;
    }
  }

  private finishTest(id: string, attributes: Readonly<Record<string, string>>): void {
    const duration = toNumber(attributes['duration']);
    const status = toStatus(attributes['status']) ?? this.verdicts.get(id) ?? 'passed';
    this.verdicts.delete(id);
    this.tree.finish(id, status, duration);
    this.timings.noteTestFinished(id, duration, this.now());
    const assertions = toNumber(attributes['assertions']);
    if (assertions !== undefined) {
      this.assertions = (this.assertions ?? 0) + assertions;
    }
  }

  /** Testo's parent `0` is the process's own root: the run root, or the folder's group. */
  private parentId(process: number, parentNodeId: string | undefined): string {
    if (parentNodeId === undefined || parentNodeId === '0') {
      return this.tops[process] ?? ROOT;
    }
    return `${String(process)}:${parentNodeId}`;
  }

  private counters(): Counter[] {
    const statuses = this.tree.testStatuses();
    return TESTO_STATUSES.map((status) => ({ status, count: statuses.filter((each) => each === status).length })).filter(
      (counter) => counter.count > 0,
    );
  }

  private progress(): { finished: number; total: number } {
    const statuses = this.tree.testStatuses();
    const finished = statuses.filter((status) => status !== undefined).length;
    return { finished, total: Math.max(this.testCount, statuses.length, finished) };
  }

  /** The first row of the spec's verdict table that applies (criterion 6). */
  private verdict(): Verdict | undefined {
    if (this.ended === undefined) {
      return undefined;
    }
    const problem = this.tree.testStatuses().some((status) => status !== undefined && PROBLEMS.has(status));
    if (this.ended.stopped) {
      return problem ? 'failureCancelled' : 'successCancelled';
    }
    if (this.runErrors.length > 0 || this.processes === 0) {
      return 'failure';
    }
    const codes = Array.from({ length: this.processes }, (_, index) => this.exitCodes[index]);
    if (codes.some((code) => typeof code === 'number' && code !== 0)) {
      return 'failure';
    }
    if (codes.every((code) => code === 0)) {
      return 'success';
    }
    return problem ? 'failure' : 'success';
  }
}

function folderId(folder: string): string {
  return `folder:${folder}`;
}

function baseName(folder: string): string {
  return folder.replace(/[\\/]+$/, '').split(/[\\/]/).pop() ?? folder;
}

function optional<K extends string>(key: K, value: string | undefined): { [P in K]?: string } {
  return (value === undefined ? {} : { [key]: value }) as { [P in K]?: string };
}

function toNumber(value: string | undefined): number | undefined {
  const number = value === undefined ? NaN : Number(value);
  return Number.isFinite(number) ? number : undefined;
}
