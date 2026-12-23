import { visibleNodes } from './filter';
import { RUN_LEVEL, type OutputChunk } from './outputLog';
import type { PanelState } from './runModel';
import { ROOT } from './runTree';
import type { TestoStatus } from './status';
import type { OutputTab, TabScope } from './tabs';

/** The scope of the output tabs, and whether it is the root: the root's Output also shows run-level messages. */
export interface PanelTabScope extends TabScope {
  readonly root: boolean;
}

/**
 * What the tabs of [selected] show: undefined with nothing selected and no counter pressed, the whole run (criterion 23);
 * otherwise the tests under it, or under the root with nothing selected, only those of the pressed counter [filter] (10a),
 * and the groups between, whose own output counts too. A group or the root is aggregated, a test is not.
 */
export function tabScope(state: PanelState, selected: string | null, filter: TestoStatus | null): PanelTabScope | undefined {
  if (selected === null) {
    return filter === null ? undefined : tabScope(state, ROOT, filter);
  }
  const root = selected === ROOT;
  const node = root ? undefined : state.nodes[selected];
  if (!root && node === undefined) {
    return undefined;
  }
  if (node !== undefined && !node.isSuite) {
    return { tests: new Set([selected]), aggregate: false, root: false };
  }
  const visible = visibleNodes(state.root.children, state.nodes, filter);
  const tests = new Set<string>();
  const visit = (id: string): void => {
    const each = state.nodes[id];
    if (each === undefined || (visible !== undefined && !visible.has(id))) {
      return;
    }
    tests.add(id);
    each.children.forEach(visit);
  };
  if (node === undefined) {
    state.root.children.forEach(visit);
  } else {
    visit(selected);
  }
  return { tests, aggregate: true, root };
}

/** The messages of [tab] under [scope], in arrival order; the level filter and `t` rule are the cards' (buildCards). */
export function tabChunks(chunks: readonly OutputChunk[], tab: OutputTab, scope: PanelTabScope | undefined): OutputChunk[] {
  const runLevel = scope === undefined || scope.root;
  const inScope = (chunk: OutputChunk): boolean =>
    chunk.test === RUN_LEVEL ? runLevel || (tab.kind === 'all' && chunk.notice === true) : scope === undefined || scope.tests.has(chunk.test);
  switch (tab.kind) {
    case 'output':
      return chunks.filter((chunk) => chunk.output && inScope(chunk));
    case 'all':
      return chunks.filter(inScope);
    case 'channel':
      return chunks.filter((chunk) => chunk.channel === tab.channel && inScope(chunk));
  }
}
