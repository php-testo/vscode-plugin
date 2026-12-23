import { parseServiceMessage, type ServiceMessage } from '../../teamcity/serviceMessage';
import type { RunObserver } from '../../vscode/runObserver';
import { ROOT, RunTree, type PanelNode } from './runTree';
import { TESTO_STATUSES, toStatus, type TestoStatus } from './status';

export type { PanelNode } from './runTree';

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

  /** Starts a new run over [folders], dropping the previous one. */
  runStarted(folders: readonly string[]): void {
    this.tree = new RunTree();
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
  }

  /** A line Testo process [process] wrote to stdout. */
  stdout(process: number, line: string): void {
    const message = parseServiceMessage(line);
    if (message !== undefined) {
      this.read(process, message);
    }
  }

  /** Lines on stderr belong to the Output tab, which the model does not build yet. */
  stderr(): void {}

  processFailed(_process: number, message: string): void {
    this.runErrors.push(message);
  }

  processExited(process: number, code: number | null): void {
    this.exitCodes[process] = code;
  }

  /** A message of the runner about a folder; [isError] when the folder could not run, as with Testo not found. */
  notice(_folder: string, text: string, isError: boolean): void {
    if (isError) {
      this.runErrors.push(text);
    }
  }

  runEnded(stopped: boolean): void {
    if (stopped) {
      this.tree.settleUnfinished('cancelled');
    }
    this.ended = { stopped };
  }

  state(): PanelState {
    const verdict = this.verdict();
    return {
      root: { children: [...this.tree.rootIds()] },
      nodes: this.tree.snapshot(),
      counters: this.counters(),
      progress: this.progress(),
      runErrors: [...this.runErrors],
      ...(verdict === undefined ? {} : { verdict }),
    };
  }

  private read(process: number, message: ServiceMessage): void {
    const attributes = message.attributes;
    if (message.name === 'testCount') {
      this.testCount += Number(attributes['count'] ?? 0) || 0;
      return;
    }
    const nodeId = attributes['nodeId'];
    if (nodeId === undefined) {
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
        });
        return;
      case 'testFinished':
      case 'testSuiteFinished':
        this.tree.finish(id, toStatus(attributes['status']), toNumber(attributes['duration']));
        return;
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
