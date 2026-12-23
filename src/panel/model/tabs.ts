import type { Chunk } from './cards';
import { isLevelVisible, type LogLevel } from './logLevel';

/** A tab of the panel's output area. */
export type OutputTab =
  | { readonly kind: 'output'; readonly title: string }
  | { readonly kind: 'all'; readonly title: string }
  | { readonly kind: 'channel'; readonly channel: string; readonly title: string };

/** What the output tabs show: the tests of the selected node, or of the counter's filter under it. */
export interface TabScope {
  /** The node ids of the tests whose messages count. */
  readonly tests: ReadonlySet<string>;
  /** A group or the root is selected, not one test. */
  readonly aggregate: boolean;
}

const OUTPUT: OutputTab = { kind: 'output', title: 'Output' };
const ALL: OutputTab = { kind: 'all', title: 'All' };

/**
 * The tabs of a selection (criteria 23–25, 10a): Output alone with nothing selected; otherwise Output, All, then one
 * tab per channel with a visible message among the scope's tests, in first-appearance order. A group does not count `t`
 * messages. The tabs are derived from the messages so far, so a late channel gets its tab with the next state (27).
 */
export function tabsFor(scope: TabScope | undefined, chunks: readonly Chunk[], minLevel: LogLevel): OutputTab[] {
  if (scope === undefined) {
    return [OUTPUT];
  }
  const channels = new Set<string>();
  for (const chunk of chunks) {
    const visible = isLevelVisible(chunk.level, minLevel) && !(scope.aggregate && chunk.flags?.testOnly === true);
    if (chunk.channel !== undefined && scope.tests.has(chunk.test) && visible) {
      channels.add(chunk.channel);
    }
  }
  return [OUTPUT, ALL, ...[...channels].map((channel): OutputTab => ({ kind: 'channel', channel, title: humanize(channel) }))];
}

/** The title to open after the tabs are rebuilt: the previous one if it is still there, otherwise Output (26). */
export function preferredTab(tabs: readonly OutputTab[], previous: string | undefined): string {
  return tabs.find((tab) => tab.title === previous)?.title ?? OUTPUT.title;
}

/** testo-plugin's tab title: dashes and underscores to spaces, the first letter capitalised. */
function humanize(channel: string): string {
  const spaced = channel.replace(/[-_]/g, ' ').trim();
  return spaced.charAt(0).toUpperCase() + spaced.slice(1);
}
