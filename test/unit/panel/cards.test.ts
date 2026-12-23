import { describe, expect, it } from 'vitest';
import { buildCards, type Chunk } from '../../../src/panel/model/cards';
import { parseChannel } from '../../../src/panel/model/channelFlags';

/** A chunk of channel [raw] (flags after its `/`) from [test]. */
function chunk(test: string, raw: string | undefined, text: string, level?: string): Chunk {
  const parsed = raw === undefined ? undefined : parseChannel(raw);
  return {
    test,
    text,
    ...(parsed === undefined ? {} : { channel: parsed.name, flags: parsed.flags }),
    ...(level === undefined ? {} : { level }),
  };
}

const LEAF = { aggregate: false, minLevel: 'debug' } as const;
const GROUP = { aggregate: true, minLevel: 'debug' } as const;

describe('buildCards', () => {
  it('merges consecutive messages of one channel and one test into one card (criterion 32)', () => {
    const { cards } = buildCards([chunk('a', 'app.log', 'one'), chunk('a', 'app.log', 'two'), chunk('b', 'app.log', 'three')], GROUP);

    expect(cards.map((card) => [card.number, card.test, card.text])).toEqual([
      [1, 'a', 'one\ntwo'],
      [2, 'b', 'three'],
    ]);
  });

  it('starts a new card when the channel changes', () => {
    const { cards } = buildCards([chunk('a', 'app.log', 'one'), chunk('a', 'sql', 'two'), chunk('a', 'app.log', 'three')], LEAF);

    expect(cards.map((card) => card.text)).toEqual(['one', 'two', 'three']);
  });

  it('gives a c message a card of its own that nothing merges into', () => {
    const { cards } = buildCards(
      [chunk('a', 'q.sql/c', 'select 1'), chunk('a', 'q.sql/c', 'select 2'), chunk('a', 'q.sql', 'select 3'), chunk('a', 'q.sql', 'select 4')],
      LEAF,
    );

    expect(cards.map((card) => card.text)).toEqual(['select 1', 'select 2', 'select 3\nselect 4']);
  });

  it('joins merged messages by their flags (criterion 33)', () => {
    const { cards } = buildCards(
      [chunk('a', 'p/s', '.'), chunk('a', 'p/s', '.'), chunk('a', 'p/n', 'done'), chunk('a', 'p', 'tail')],
      LEAF,
    );

    expect(cards.map((card) => card.text)).toEqual(['..\n\ndone\n\ntail']);
  });

  it('glues plain process output with no channel', () => {
    const { cards } = buildCards([chunk('a', undefined, 'abc'), chunk('a', undefined, 'def\n')], LEAF);

    expect(cards.map((card) => card.text)).toEqual(['abcdef\n']);
  });

  it('keeps the level of the first message of a card', () => {
    const { cards } = buildCards([chunk('a', 'app.log', 'one', 'error'), chunk('a', 'app.log', 'two', 'info')], LEAF);

    expect(cards.map((card) => card.level)).toEqual(['error']);
  });

  it('leaves t messages out under a group and shows them under their test (criterion 34)', () => {
    const chunks = [chunk('a', 'trace/t', 'secret'), chunk('a', 'app.log', 'shown')];

    expect(buildCards(chunks, GROUP).cards.map((card) => card.text)).toEqual(['shown']);
    expect(buildCards(chunks, LEAF).cards.map((card) => card.text)).toEqual(['secret', 'shown']);
  });

  it('leaves out messages below the minimum level (criterion 36)', () => {
    const { cards } = buildCards([chunk('a', 'app.log', 'noise', 'debug'), chunk('a', 'sql', 'kept', 'error')], {
      aggregate: false,
      minLevel: 'info',
    });

    expect(cards.map((card) => card.text)).toEqual(['kept']);
  });

  it('shows the first 300 cards and says the rest is hidden (criterion 35)', () => {
    const chunks = Array.from({ length: 301 }, (_, index) => chunk('a', 'q.sql/c', `select ${String(index)}`));
    const { cards, truncated } = buildCards(chunks, LEAF);

    expect(cards).toHaveLength(300);
    expect(cards.at(-1)?.text).toBe('select 299');
    expect(truncated).toBe(true);
    expect(buildCards(chunks.slice(0, 300), LEAF).truncated).toBe(false);
  });
});
