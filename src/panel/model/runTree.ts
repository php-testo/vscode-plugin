import { worstStatus, type TestoStatus } from './status';

/** One node of the per-run tree. Ids are namespaced by process, so two processes never clash. */
export interface PanelNode {
  readonly id: string;
  readonly name: string;
  readonly children: readonly string[];
  readonly isSuite: boolean;
  /** Undefined while the node runs. */
  readonly status?: TestoStatus;
  /** Milliseconds; a group's is the sum of its children's. */
  readonly duration?: number;
  /** The PHPDoc summary Testo sends as `metainfo`. */
  readonly description?: string;
  readonly locationHint?: string;
  /** The Testo `testType`, which tells apart items of one hint (`test`, `inline` …). */
  readonly testType?: string;
}

/** What a node message says about a node when it starts. */
export interface NodeStart {
  readonly id: string;
  readonly parent: string;
  readonly name: string;
  readonly isSuite: boolean;
  readonly description?: string;
  readonly locationHint?: string;
  /** The Testo `testType`, which tells apart items of one hint (`test`, `inline` …). */
  readonly testType?: string;
  /** A folder group: no Testo node, its status is the worst of its children's. */
  readonly isFolder?: boolean;
}

interface MutableNode {
  start: NodeStart;
  children: string[];
  status?: TestoStatus;
  duration?: number;
}

export const ROOT = 'root';

/** The nodes of a run, each under its parent; a node whose parent is not known yet waits under the root. */
export class RunTree {
  private readonly nodes = new Map<string, MutableNode>();
  private readonly rootChildren: string[] = [];

  add(start: NodeStart): void {
    const existing = this.nodes.get(start.id);
    if (existing !== undefined) {
      this.detach(start.id, existing.start.parent);
    }
    this.nodes.set(start.id, { start, children: existing?.children ?? [] });
    this.attach(start.id, start.parent);
    this.adoptOrphans(start.id);
  }

  finish(id: string, status: TestoStatus | undefined, duration: number | undefined): void {
    const node = this.nodes.get(id);
    if (node === undefined) {
      return;
    }
    // A Testo that sends no status (0.10.39): a group closes with the worst status of its children.
    const settled = status ?? (node.start.isSuite ? this.worstChild(node.children) : undefined);
    if (settled !== undefined) {
      node.status = settled;
    }
    if (duration !== undefined) {
      node.duration = duration;
    }
  }

  /**
   * Gives [status] to every test that has none yet, then each open group the worst status of its children, or
   * [status] when it holds none.
   */
  settleUnfinished(status: TestoStatus): void {
    for (const node of this.nodes.values()) {
      if (!node.start.isSuite && node.status === undefined) {
        node.status = status;
      }
    }
    for (const id of this.rootChildren) {
      this.settleGroup(id, status);
    }
  }

  /** The statuses of the tests (not the groups), unfinished ones as undefined. */
  testStatuses(): (TestoStatus | undefined)[] {
    return [...this.nodes.values()].filter((node) => !node.start.isSuite).map((node) => node.status);
  }

  rootIds(): readonly string[] {
    return this.rootChildren;
  }

  snapshot(): Record<string, PanelNode> {
    const nodes: Record<string, PanelNode> = {};
    for (const [id, node] of this.nodes) {
      const start = node.start;
      const duration = this.durationOf(id);
      const status = this.statusOf(id);
      nodes[id] = {
        id,
        name: start.name,
        isSuite: start.isSuite,
        ...(start.description === undefined ? {} : { description: start.description }),
        ...(start.locationHint === undefined ? {} : { locationHint: start.locationHint }),
        ...(start.testType === undefined ? {} : { testType: start.testType }),
        children: [...node.children],
        ...(status === undefined ? {} : { status }),
        ...(duration === undefined ? {} : { duration }),
      };
    }
    return nodes;
  }

  /** Settles the open groups under [id], children first, and returns the status [id] ends with. */
  private settleGroup(id: string, empty: TestoStatus): TestoStatus | undefined {
    const node = this.nodes.get(id);
    if (node === undefined) {
      return undefined;
    }
    const children = node.children.map((child) => this.settleGroup(child, empty)).filter((status) => status !== undefined);
    if (node.start.isSuite && node.start.isFolder !== true && node.status === undefined) {
      node.status = worstStatus(children) ?? empty;
    }
    return this.statusOf(id);
  }

  private worstChild(children: readonly string[]): TestoStatus | undefined {
    return worstStatus(children.map((child) => this.statusOf(child)).filter((status) => status !== undefined));
  }

  private statusOf(id: string): TestoStatus | undefined {
    const node = this.nodes.get(id);
    if (node?.start.isFolder !== true) {
      return node?.status;
    }
    return worstStatus(node.children.map((child) => this.statusOf(child)).filter((status) => status !== undefined));
  }

  private durationOf(id: string): number | undefined {
    const node = this.nodes.get(id);
    if (node === undefined || !node.start.isSuite) {
      return node?.duration;
    }
    const durations = node.children.map((child) => this.durationOf(child)).filter((value) => value !== undefined);
    return durations.length === 0 ? undefined : durations.reduce((sum, value) => sum + value, 0);
  }

  private siblingsOf(parent: string): string[] | undefined {
    return parent === ROOT ? this.rootChildren : this.nodes.get(parent)?.children;
  }

  private attach(id: string, parent: string): void {
    (this.siblingsOf(parent) ?? this.rootChildren).push(id);
  }

  private detach(id: string, parent: string): void {
    for (const siblings of [this.siblingsOf(parent), this.rootChildren]) {
      const index = siblings?.indexOf(id) ?? -1;
      if (index >= 0) {
        siblings?.splice(index, 1);
        return;
      }
    }
  }

  /** Moves the nodes that waited under the root for [parent] into it. */
  private adoptOrphans(parent: string): void {
    const target = this.nodes.get(parent);
    for (const id of [...this.rootChildren]) {
      if (this.nodes.get(id)?.start.parent === parent) {
        this.rootChildren.splice(this.rootChildren.indexOf(id), 1);
        target?.children.push(id);
      }
    }
  }
}
