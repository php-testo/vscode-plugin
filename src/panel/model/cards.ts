import { separatorNewlines, type ChannelFlags, type Separation } from './channelFlags';
import { isLevelVisible, type LogLevel } from './logLevel';

/** One message as the run model keeps it: what a test wrote, on a channel or as plain output. */
export interface Chunk {
  /** The node id of the test that wrote it. */
  readonly test: string;
  readonly text: string;
  readonly level?: string;
  /** The bare channel name; undefined for plain process output. */
  readonly channel?: string;
  readonly flags?: ChannelFlags;
}

/** A card of a channel or All tab: one message, or consecutive messages of one channel and one test. */
export interface Card {
  /** `#N` in the card's header, from 1. */
  readonly number: number;
  readonly test: string;
  readonly channel?: string;
  /** The level of the card's first message. */
  readonly level?: string;
  readonly text: string;
}

export interface CardOptions {
  /** A group or the whole run is shown: `t` messages stay out (criterion 34). */
  readonly aggregate: boolean;
  readonly minLevel: LogLevel;
}

/** At most this many cards per tab (criterion 35). */
export const MAX_CARDS = 300;

interface Building {
  number: number;
  test: string;
  channel?: string;
  level?: string;
  text: string;
  /** Undefined when the card is a `c` card that nothing merges into. */
  mergeKey?: string;
  separation: Separation;
}

/** The cards of a tab from its chunks in arrival order, by testo-plugin's merge rules (criteria 32–36). */
export function buildCards(chunks: readonly Chunk[], options: CardOptions): { readonly cards: Card[]; readonly truncated: boolean } {
  const cards: Building[] = [];
  let truncated = false;
  for (const chunk of chunks) {
    if (!shows(chunk, options)) {
      continue;
    }
    const separation = chunk.channel === undefined ? 'stream' : (chunk.flags?.separation ?? 'default');
    const ownCard = chunk.channel !== undefined && chunk.flags?.card === true;
    const mergeKey = ownCard ? undefined : JSON.stringify([chunk.channel ?? null, chunk.test]);
    const last = cards.at(-1);
    if (last !== undefined && mergeKey !== undefined && last.mergeKey === mergeKey) {
      last.text += '\n'.repeat(separatorNewlines(last.separation, separation, last.text, chunk.text)) + chunk.text;
      last.separation = separation;
      continue;
    }
    if (cards.length >= MAX_CARDS) {
      truncated = true;
      continue;
    }
    cards.push({
      number: cards.length + 1,
      test: chunk.test,
      ...(chunk.channel === undefined ? {} : { channel: chunk.channel }),
      ...(chunk.level === undefined ? {} : { level: chunk.level }),
      text: chunk.text,
      ...(mergeKey === undefined ? {} : { mergeKey }),
      separation,
    });
  }
  return { cards: cards.map(toCard), truncated };
}

function toCard(card: Building): Card {
  return {
    number: card.number,
    test: card.test,
    ...(card.channel === undefined ? {} : { channel: card.channel }),
    ...(card.level === undefined ? {} : { level: card.level }),
    text: card.text,
  };
}

function shows(chunk: Chunk, options: CardOptions): boolean {
  if (chunk.text === '' || !isLevelVisible(chunk.level, options.minLevel)) {
    return false;
  }
  return !(options.aggregate && chunk.flags?.testOnly === true);
}
