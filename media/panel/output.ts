import { buildCards, type Card } from '../../src/panel/model/cards';
import { channelIcon, channelTint, type Tint } from '../../src/panel/model/channelLook';
import { isLevelVisible, LOG_LEVELS, type LogLevel } from '../../src/panel/model/logLevel';
import { RUN_LEVEL, type OutputChunk } from '../../src/panel/model/outputLog';
import type { PanelState } from '../../src/panel/model/runModel';
import { tabChunks, tabScope, type PanelTabScope } from '../../src/panel/model/tabContent';
import { preferredTab, tabsFor, type OutputTab } from '../../src/panel/model/tabs';
import type { ViewState } from '../../src/panel/protocol';
import { element, spinner, statusIcon } from './dom';
import { patchChildren } from './patch';
import { renderText, type TextActions } from './text';

export interface OutputActions {
  select(nodeId: string): void;
  setLevel(level: LogLevel): void;
  openFile(path: string, line: number): void;
}

/** The colour group of a level label (criterion 31); the style sheet maps each to its theme variable. */
const LEVEL_GROUPS: Readonly<Record<string, string>> = {
  emergency: 'error',
  alert: 'error',
  critical: 'error',
  error: 'error',
  stderr: 'error',
  warning: 'warning',
  notice: 'notice',
  info: 'info',
  debug: 'debug',
};

/** The output area under the tree: the tab strip, the level picker and the open tab (criteria 23–37). */
export class OutputView {
  private readonly bar = element('div', 'output-bar');
  private readonly content = element('div', 'output-content');
  readonly element = element('div', 'output', this.bar, this.content);
  private current: string | undefined;
  private last: { state: PanelState; view: ViewState } | undefined;
  private readonly unfolded = new Set<string>();
  /** The selection and the tab on screen: another pair opens at the top. */
  private place: string | undefined;
  private readonly text: TextActions;

  constructor(private readonly actions: OutputActions) {
    this.text = {
      openFile: (path, line) => {
        actions.openFile(path, line);
      },
      isUnfolded: (key) => this.unfolded.has(key),
      unfold: (key) => {
        this.unfolded.add(key);
        this.rerender();
      },
    };
  }

  /** A new run folds every stack trace again. */
  reset(): void {
    this.unfolded.clear();
  }

  render(state: PanelState, view: ViewState): void {
    this.last = { state, view };
    const scope = tabScope(state, view.selected, view.filter);
    // With nothing selected only Output is built (23), even while a pressed counter narrows its scope (10a).
    const tabs = tabsFor(view.selected === null ? undefined : scope, state.output, view.minLevel);
    this.current = preferredTab(tabs, this.current);
    const tab = tabs.find((each) => each.title === this.current) ?? tabs[0];
    patchChildren(this.bar, [this.strip(state, tabs, scope), this.picker(view.minLevel)]);
    const blocks = tab === undefined ? [] : tab.kind === 'output' ? this.plain(state, scope, view.minLevel) : this.cards(state, tab, scope, view.minLevel);
    patchChildren(this.content, blocks);
    const place = JSON.stringify([view.selected, this.current]);
    if (place !== this.place) {
      this.place = place;
      this.content.scrollTop = 0;
    }
  }

  private rerender(): void {
    if (this.last !== undefined) {
      this.render(this.last.state, this.last.view);
    }
  }

  private strip(state: PanelState, tabs: readonly OutputTab[], scope: PanelTabScope | undefined): HTMLElement {
    const strip = element('div', 'tabs');
    strip.setAttribute('role', 'tablist');
    for (const tab of tabs) {
      const button = element('button', 'tab', tab.title);
      if (tab.kind === 'channel') {
        button.prepend(tabIcon(tab.channel, state, tabChunks(state.output, tab, scope)));
      }
      button.setAttribute('role', 'tab');
      button.setAttribute('aria-selected', String(tab.title === this.current));
      button.addEventListener('click', () => {
        this.current = tab.title;
        this.rerender();
      });
      strip.append(button);
    }
    return strip;
  }

  /** `{Level} +`: the level and every more severe one show (criterion 36). */
  private picker(minLevel: LogLevel): HTMLElement {
    const select = element('select', 'level-picker');
    select.setAttribute('aria-label', 'Minimum log level');
    for (const level of LOG_LEVELS) {
      const option = element('option', '', `${capitalise(level)} +`);
      option.value = level;
      if (level === minLevel) {
        option.setAttribute('selected', '');
      }
      select.append(option);
    }
    select.value = minLevel;
    select.addEventListener('change', () => {
      const level = LOG_LEVELS.find((each) => each === select.value);
      if (level !== undefined) {
        this.actions.setLevel(level);
      }
    });
    return select;
  }

  /** The Output tab: plain text; under a group each test's text starts with its icon and its name as a link (29). */
  private plain(state: PanelState, scope: PanelTabScope | undefined, minLevel: LogLevel): HTMLElement[] {
    const chunks = visibleOf(tabChunks(state.output, { kind: 'output', title: 'Output' }, scope), scope, minLevel);
    const position = new Map(state.output.map((chunk, index) => [chunk, index]));
    const aggregate = scope?.aggregate ?? true;
    const blocks: HTMLElement[] = [];
    let previous: string | undefined;
    for (const chunk of chunks) {
      if (aggregate && chunk.test !== previous && chunk.test !== RUN_LEVEL) {
        const node = state.nodes[chunk.test];
        blocks.push(element('div', 'output-test', node?.status === undefined ? spinner() : statusIcon(node.status), this.link(chunk.test, node?.name ?? chunk.test)));
      }
      previous = chunk.test;
      const key = String(position.get(chunk) ?? -1);
      blocks.push(element('pre', `output-text${chunk.level === 'stderr' ? ' stderr' : ''}`, ...renderText(withoutAnsi(chunk.text), key, true, this.text)));
    }
    return blocks;
  }

  /** A channel or the All tab: cards with a sticky header (criterion 30), at most 300 (35). */
  private cards(state: PanelState, tab: OutputTab, scope: PanelTabScope | undefined, minLevel: LogLevel): HTMLElement[] {
    const { cards, truncated } = buildCards(tabChunks(state.output, tab, scope), { aggregate: scope?.aggregate ?? true, minLevel });
    const shown = cards.map((card) => this.card(state, card, tab.kind === 'all'));
    if (truncated) {
      shown.push(element('div', 'truncated', `… further messages hidden (showing first ${String(cards.length)})`));
    }
    return shown;
  }

  private card(state: PanelState, card: Card, showChannel: boolean): HTMLElement {
    const node = state.nodes[card.test];
    const header = element('div', 'card-header', `#${String(card.number)}`);
    if (showChannel && card.channel !== undefined) {
      header.append(` · ${card.channel}`);
    }
    if (card.test !== RUN_LEVEL) {
      header.append(' · ', this.link(card.test, node?.name ?? card.test));
    }
    if (node?.description !== undefined) {
      header.append(` — ${node.description}`);
    }
    if (card.level !== undefined) {
      header.append(element('span', `card-level level-${LEVEL_GROUPS[card.level.toLowerCase()] ?? 'other'}`, card.level));
    }
    const copy = element('button', 'card-copy', 'Copy');
    copy.addEventListener('click', () => {
      void navigator.clipboard.writeText(card.text);
    });
    header.append(copy);
    return element('div', 'card', header, element('pre', 'card-text', ...renderText(card.text, '', false, this.text)));
  }

  private link(nodeId: string, name: string): HTMLElement {
    const link = element('a', 'test-link', name);
    link.setAttribute('href', '#');
    link.dataset['nodeId'] = nodeId;
    link.addEventListener('click', (event) => {
      event.preventDefault();
      this.actions.select(nodeId);
    });
    return link;
  }
}

/** The level filter and the `t` rule, as the cards apply them (criteria 34, 36, 37). */
function visibleOf(chunks: readonly OutputChunk[], scope: PanelTabScope | undefined, minLevel: LogLevel): OutputChunk[] {
  const aggregate = scope?.aggregate ?? true;
  return chunks.filter((chunk) => chunk.text !== '' && isLevelVisible(chunk.level, minLevel) && !(aggregate && chunk.flags?.testOnly === true));
}

/** A channel tab's icon in its tint; the style sheet picks the light or the dark tint by the theme (criteria 40, 41). */
function tabIcon(channel: string, state: PanelState, chunks: readonly OutputChunk[]): HTMLElement {
  const hints = state.channelHints[channel];
  const look = channelIcon(channel, hints?.icon);
  const icon = element('span', look.kind === 'dot' ? 'channel-icon channel-dot' : `channel-icon codicon codicon-${look.name}`);
  icon.setAttribute('aria-hidden', 'true');
  const [light, dark] = tintColours(channelTint(channel, hints?.color, chunks));
  icon.style.setProperty('--tint-light', light);
  icon.style.setProperty('--tint-dark', dark);
  return icon;
}

function tintColours(tint: Tint): [string, string] {
  switch (tint.kind) {
    case 'rgb':
      return [tint.value, tint.value];
    case 'ansi': {
      const colour = `var(--vscode-terminal-ansi${capitalise(tint.colour)})`;
      return [colour, colour];
    }
    case 'hue':
      return [tint.light, tint.dark];
  }
}

function capitalise(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** The text without ANSI colour codes; showing the colours is S4.3's (criterion 41). */
function withoutAnsi(text: string): string {
  // eslint-disable-next-line no-control-regex -- the escape character is what an ANSI code starts with.
  return text.replace(/\u001b\[[0-9;]*m/g, '');
}
