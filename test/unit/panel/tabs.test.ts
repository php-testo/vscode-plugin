import { describe, expect, it } from 'vitest';
import type { Chunk } from '../../../src/panel/model/cards';
import { parseChannel } from '../../../src/panel/model/channelFlags';
import { preferredTab, tabsFor } from '../../../src/panel/model/tabs';

function chunk(test: string, raw: string, level?: string): Chunk {
  const { name, flags } = parseChannel(raw);
  return { test, text: 'x', channel: name, flags, ...(level === undefined ? {} : { level }) };
}

const titles = (tabs: readonly { readonly title: string }[]): string[] => tabs.map((tab) => tab.title);

describe('tabsFor', () => {
  const chunks = [chunk('a', 'sql'), chunk('b', 'app-log'), chunk('a', 'trace/t'), chunk('b', 'debug_dump', 'debug'), chunk('a', 'sql')];

  it('shows only Output while nothing is selected (criterion 23)', () => {
    expect(titles(tabsFor(undefined, chunks, 'debug'))).toEqual(['Output']);
  });

  it('gives a group Output, All, then each channel with a visible message among its tests, in first-appearance order (24)', () => {
    const group = { tests: new Set(['a', 'b']), aggregate: true };

    expect(titles(tabsFor(group, chunks, 'debug'))).toEqual(['Output', 'All', 'Sql', 'App log', 'Debug dump']);
    expect(titles(tabsFor(group, chunks, 'info'))).toEqual(['Output', 'All', 'Sql', 'App log']);
  });

  it('gives a test Output, All, then each of its channels, t channels included (25)', () => {
    const leaf = { tests: new Set(['a']), aggregate: false };

    expect(titles(tabsFor(leaf, chunks, 'debug'))).toEqual(['Output', 'All', 'Sql', 'Trace']);
  });

  it('builds the tabs of a group from the tests a pressed counter leaves (10a)', () => {
    const failedOnly = { tests: new Set(['b']), aggregate: true };

    expect(titles(tabsFor(failedOnly, chunks, 'debug'))).toEqual(['Output', 'All', 'App log', 'Debug dump']);
  });

  it('names a channel tab after its channel', () => {
    const leaf = { tests: new Set(['a']), aggregate: false };

    expect(tabsFor(leaf, chunks, 'debug').find((tab) => tab.title === 'Sql')).toEqual({ kind: 'channel', channel: 'sql', title: 'Sql' });
  });
});

describe('preferredTab (criterion 26)', () => {
  it('keeps the tab with the previous title, else Output', () => {
    const tabs = [
      { kind: 'output', title: 'Output' },
      { kind: 'all', title: 'All' },
      { kind: 'channel', channel: 'sql', title: 'Sql' },
    ] as const;

    expect(preferredTab(tabs, 'Sql')).toBe('Sql');
    expect(preferredTab(tabs, 'Gone')).toBe('Output');
    expect(preferredTab(tabs, undefined)).toBe('Output');
  });
});
