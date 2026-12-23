/** How a message joins the previous message of its card (testo-plugin's ChannelSeparation). */
export type Separation = 'stream' | 'default' | 'block' | 'newBlock';

/** The flags after the `/` of a `channel` attribute. */
export interface ChannelFlags {
  readonly separation: Separation;
  /** `c`: the message is a card of its own that nothing merges into. */
  readonly card: boolean;
  /** `t`: shown only while its own test is selected. */
  readonly testOnly: boolean;
}

export interface ParsedChannel {
  readonly name: string;
  readonly flags: ChannelFlags;
}

const SEPARATIONS: Readonly<Record<string, Separation>> = { s: 'stream', b: 'block', n: 'newBlock' };

/** Line breaks a separation guarantees before and after its message. */
const BREAKS: Readonly<Record<Separation, { readonly before: number; readonly after: number }>> = {
  stream: { before: 0, after: 0 },
  default: { before: 1, after: 0 },
  block: { before: 1, after: 1 },
  newBlock: { before: 2, after: 2 },
};

/**
 * Splits a raw `channel` attribute at its first `/` into the name and the flags; unknown letters are ignored and the
 * last of `s`, `b`, `n` wins (criterion 33).
 */
export function parseChannel(raw: string): ParsedChannel {
  const slash = raw.indexOf('/');
  if (slash < 0) {
    return { name: raw, flags: { separation: 'default', card: false, testOnly: false } };
  }
  let separation: Separation = 'default';
  let card = false;
  let testOnly = false;
  for (const letter of raw.slice(slash + 1)) {
    separation = SEPARATIONS[letter] ?? separation;
    card ||= letter === 'c';
    testOnly ||= letter === 't';
  }
  return { name: raw.slice(0, slash), flags: { separation, card, testOnly } };
}

/**
 * The line breaks to insert between a card's [accumulated] text and the next [message]: the larger of the previous
 * message's `after` and this one's `before`, less the breaks already at the boundary, never below 0.
 */
export function separatorNewlines(previous: Separation | undefined, current: Separation, accumulated: string, message: string): number {
  if (accumulated === '') {
    return 0;
  }
  const required = Math.max(previous === undefined ? 0 : BREAKS[previous].after, BREAKS[current].before);
  const have = trailingBreaks(accumulated) + leadingBreaks(message);
  return Math.max(required - have, 0);
}

function trailingBreaks(text: string): number {
  return text.length - text.replace(/\n+$/, '').length;
}

function leadingBreaks(text: string): number {
  return text.length - text.replace(/^\n+/, '').length;
}
