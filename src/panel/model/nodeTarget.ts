import { locationOf } from '../../testo/runReader';
import { itemsToOpen } from '../../testo/resultPlacement';
import type { PanelNode } from './runTree';

/**
 * The id of the Test Explorer item a run-tree node reruns: the first that exists of those S4's Open tries (S12
 * criterion 11, assumption 5). Undefined for a node with no location, such as a folder group or a run-level suite, and
 * for one whose file has no item (criterion 14). [toHost] maps a file Testo named to the host.
 */
export function nodeItem(
  node: Pick<PanelNode, 'locationHint' | 'testType'>,
  toHost: (file: string) => string,
  exists: (id: string) => boolean,
): string | undefined {
  const location = locationOf(node.locationHint, toHost);
  return location === undefined ? undefined : itemsToOpen(location, node.testType).find(exists);
}

/**
 * The items of a run's nodes, kept for the run: a finished node's answer stands, a running one is asked again, since
 * the runner may create its data set item meanwhile.
 */
export class NodeTargets {
  private readonly known = new Map<string, string | undefined>();

  constructor(private readonly itemOfNode: (node: PanelNode) => string | undefined) {}

  /** Forgets every answer: a new run. */
  clear(): void {
    this.known.clear();
  }

  /** The ids of the nodes that map to an item, in the order of [nodes]. */
  runnable(nodes: Readonly<Record<string, PanelNode>>): string[] {
    return Object.keys(nodes).filter((id) => this.itemOf(nodes, id) !== undefined);
  }

  /** The item id of node [id]; undefined when it maps to none or is not in [nodes]. */
  itemOf(nodes: Readonly<Record<string, PanelNode>>, id: string): string | undefined {
    if (this.known.has(id)) {
      return this.known.get(id);
    }
    const node = nodes[id];
    if (node === undefined) {
      return undefined;
    }
    const item = this.itemOfNode(node);
    if (node.status !== undefined || node.isSuite) {
      this.known.set(id, item);
    }
    return item;
  }
}
