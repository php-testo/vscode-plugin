import { parseServiceMessage, type ServiceMessage } from '../../teamcity/serviceMessage';
import { TESTO_STATUSES, toStatus, type TestoStatus } from './status';

/** One node of the per-run tree. Ids are namespaced by process, so two processes never clash. */
export interface PanelNode {
  readonly id: string;
  readonly name: string;
  readonly children: readonly string[];
  readonly isSuite: boolean;
  /** Undefined while the node runs. */
  readonly status?: TestoStatus;
}

export interface Counter {
  readonly status: TestoStatus;
  readonly count: number;
}

/** What the panel shows, as plain data that can be posted to the webview. */
export interface PanelState {
  readonly root: { readonly children: readonly string[] };
  readonly nodes: Readonly<Record<string, PanelNode>>;
  readonly counters: readonly Counter[];
  readonly progress: { readonly finished: number; readonly total: number };
}

interface MutableNode {
  id: string;
  name: string;
  parent: string;
  children: string[];
  isSuite: boolean;
  status?: TestoStatus;
}

const ROOT = 'root';

/**
 * The latest run, built from the raw lines of each Testo process. The extension host owns it and posts its
 * {@link PanelState} to the webview; it imports nothing from VS Code.
 */
export class RunModel {
  private readonly nodes = new Map<string, MutableNode>();
  private readonly rootChildren: string[] = [];
  private testCount = 0;

  /** A line Testo process [process] wrote to stdout. */
  stdout(process: number, line: string): void {
    const message = parseServiceMessage(line);
    if (message !== undefined) {
      this.read(process, message);
    }
  }

  state(): PanelState {
    const nodes: Record<string, PanelNode> = {};
    for (const node of this.nodes.values()) {
      nodes[node.id] = {
        id: node.id,
        name: node.name,
        children: [...node.children],
        isSuite: node.isSuite,
        ...(node.status === undefined ? {} : { status: node.status }),
      };
    }
    return { root: { children: [...this.rootChildren] }, nodes, counters: this.counters(), progress: this.progress() };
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
        this.add(id, parentId(process, attributes['parentNodeId']), attributes['name'] ?? '', message.name === 'testSuiteStarted');
        return;
      case 'testFinished':
      case 'testSuiteFinished': {
        const node = this.nodes.get(id);
        const status = toStatus(attributes['status']);
        if (node !== undefined && status !== undefined) {
          node.status = status;
        }
        return;
      }
    }
  }

  private add(id: string, parent: string, name: string, isSuite: boolean): void {
    this.nodes.set(id, { id, name, parent, children: [], isSuite });
    const siblings = parent === ROOT ? this.rootChildren : this.nodes.get(parent)?.children;
    siblings?.push(id);
  }

  private tests(): MutableNode[] {
    return [...this.nodes.values()].filter((node) => !node.isSuite);
  }

  private counters(): Counter[] {
    const tests = this.tests();
    return TESTO_STATUSES.map((status) => ({ status, count: tests.filter((test) => test.status === status).length })).filter(
      (counter) => counter.count > 0,
    );
  }

  private progress(): { finished: number; total: number } {
    const tests = this.tests();
    const finished = tests.filter((test) => test.status !== undefined).length;
    return { finished, total: Math.max(this.testCount, tests.length, finished) };
  }
}

function parentId(process: number, parentNodeId: string | undefined): string {
  return parentNodeId === undefined || parentNodeId === '0' ? ROOT : `${String(process)}:${parentNodeId}`;
}
