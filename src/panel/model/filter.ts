import type { PanelNode } from './runTree';
import type { TestoStatus } from './status';

/**
 * The nodes a pressed counter leaves in the tree: the tests with [status] and the groups that hold them
 * (criterion 10). Undefined when nothing is pressed: every node shows.
 */
export function visibleNodes(
  roots: readonly string[],
  nodes: Readonly<Record<string, PanelNode>>,
  status: TestoStatus | null,
): Set<string> | undefined {
  if (status === null) {
    return undefined;
  }
  const visible = new Set<string>();
  const visit = (id: string): boolean => {
    const node = nodes[id];
    if (node === undefined) {
      return false;
    }
    const shown = node.isSuite ? node.children.map(visit).includes(true) : node.status === status;
    if (shown) {
      visible.add(id);
    }
    return shown;
  };
  roots.forEach(visit);
  return visible;
}
