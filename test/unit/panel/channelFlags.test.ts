import { describe, expect, it } from 'vitest';
import { parseChannel, separatorNewlines } from '../../../src/panel/model/channelFlags';

// Cases ported from testo-plugin's ChannelMessageFlagsTest (criteria 32, 33).
const DEFAULTS = { separation: 'default', card: false, testOnly: false };

describe('parseChannel', () => {
  it('reads a plain name with no flags', () => {
    expect(parseChannel('app.log')).toEqual({ name: 'app.log', flags: DEFAULTS });
  });

  it('reads the card flag', () => {
    expect(parseChannel('query.sql/c')).toEqual({ name: 'query.sql', flags: { ...DEFAULTS, card: true } });
  });

  it('combines test-only with a separation', () => {
    expect(parseChannel('app.log/tn')).toEqual({ name: 'app.log', flags: { ...DEFAULTS, separation: 'newBlock', testOnly: true } });
  });

  it('lets the last of the exclusive separations win', () => {
    expect(parseChannel('app.log/sn').flags.separation).toBe('newBlock');
    expect(parseChannel('app.log/ns').flags.separation).toBe('stream');
  });

  it('keeps both card and separation', () => {
    expect(parseChannel('query.sql/cs').flags).toEqual({ ...DEFAULTS, card: true, separation: 'stream' });
  });

  it('reads stream with test-only', () => {
    expect(parseChannel('trace.log/ts').flags).toEqual({ ...DEFAULTS, separation: 'stream', testOnly: true });
  });

  it('splits the name off at the slash and ignores unknown letters', () => {
    expect(parseChannel('foo/bar')).toEqual({ name: 'foo', flags: { ...DEFAULTS, separation: 'block' } });
  });

  it('applies a known flag next to unknown letters', () => {
    expect(parseChannel('app.log/nx')).toEqual({ name: 'app.log', flags: { ...DEFAULTS, separation: 'newBlock' } });
  });

  it('leaves the defaults for a lone unknown letter or an empty flag section', () => {
    expect(parseChannel('app.log/x')).toEqual({ name: 'app.log', flags: DEFAULTS });
    expect(parseChannel('app.log/')).toEqual({ name: 'app.log', flags: DEFAULTS });
  });

  it('splits on the first slash', () => {
    expect(parseChannel('a/b/c')).toEqual({ name: 'a', flags: { ...DEFAULTS, separation: 'block', card: true } });
  });

  it('reads a repeated letter once', () => {
    expect(parseChannel('q.sql/cc').flags).toEqual({ ...DEFAULTS, card: true });
  });
});

describe('separatorNewlines', () => {
  it('puts nothing before the first message', () => {
    expect(separatorNewlines(undefined, 'default', '', 'hello')).toBe(0);
  });

  it('inserts one break by default when there is none', () => {
    expect(separatorNewlines('default', 'default', 'a', 'b')).toBe(1);
  });

  it('never doubles a break already at the boundary', () => {
    expect(separatorNewlines('default', 'default', 'a\n', 'b')).toBe(0);
    expect(separatorNewlines('default', 'default', 'a', '\nb')).toBe(0);
  });

  it('glues stream messages', () => {
    expect(separatorNewlines('default', 'stream', 'a', 'b')).toBe(0);
    expect(separatorNewlines('stream', 'stream', '...', '.')).toBe(0);
  });

  it('guarantees a blank line before a new block', () => {
    expect(separatorNewlines('default', 'newBlock', 'a', 'b')).toBe(2);
    expect(separatorNewlines('default', 'newBlock', 'a\n', 'b')).toBe(1);
    expect(separatorNewlines('default', 'newBlock', 'a\n\n', 'b')).toBe(0);
  });

  it('pads a block against either neighbour', () => {
    expect(separatorNewlines('block', 'stream', 'a', 'b')).toBe(1);
    expect(separatorNewlines('default', 'block', 'a', 'b')).toBe(1);
  });
});
