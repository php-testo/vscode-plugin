import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { runRowContext } from '../../../src/testo/infection/viewText';

// Spec S15, criterion 6: the context menu of a «Mutation Runs» row offers Pin or Unpin, Open Mutation Report only when
// the run has a report, Rerun Mutation Testing not while that run is in progress, and Reveal Test Run.

interface MenuEntry {
  readonly command?: string;
  readonly submenu?: string;
  readonly when?: string;
  readonly group?: string;
}

interface Manifest {
  readonly contributes: {
    readonly commands: readonly { readonly command: string; readonly title: string }[];
    readonly menus: Readonly<Record<string, readonly MenuEntry[]>>;
  };
}

const manifest = JSON.parse(readFileSync('package.json', 'utf8')) as Manifest;
const { commands, menus } = manifest.contributes;
const PREFIX = 'testo.mutationRuns.';
const VIEW_ITEM = /^testo\.enabled && view == testo\.mutationRuns && viewItem =~ \/(.+?)\/$/;

/** The titles the row menu offers for a row with the [context] value, in menu order. */
function offered(context: string): string[] {
  return (menus['view/item/context'] ?? [])
    .filter((entry) => (entry.command ?? '').startsWith(PREFIX))
    .filter((entry) => {
      const match = VIEW_ITEM.exec(entry.when ?? '');
      return match?.[1] !== undefined && new RegExp(match[1]).test(context);
    })
    .sort((a, b) => (a.group ?? '').localeCompare(b.group ?? ''))
    .map((entry) => commands.find((each) => each.command === entry.command)?.title ?? '');
}

describe('the row menu of «Mutation Runs» (S15 criterion 6)', () => {
  it('offers Pin, Open Mutation Report, Rerun Mutation Testing and Reveal Test Run on a kept run with a report', () => {
    expect(offered(runRowContext({ pinned: false, running: false, report: true }))).toEqual([
      'Pin',
      'Open Mutation Report',
      'Rerun Mutation Testing',
      'Reveal Test Run',
    ]);
  });

  it('offers Unpin in place of Pin on a pinned run', () => {
    expect(offered(runRowContext({ pinned: true, running: false, report: true }))).toEqual([
      'Unpin',
      'Open Mutation Report',
      'Rerun Mutation Testing',
      'Reveal Test Run',
    ]);
  });

  it('offers no Open Mutation Report on a run without a report', () => {
    expect(offered(runRowContext({ pinned: false, running: false, report: false }))).toEqual(['Pin', 'Rerun Mutation Testing', 'Reveal Test Run']);
  });

  it('offers no Rerun Mutation Testing while the run is in progress', () => {
    expect(offered(runRowContext({ pinned: false, running: true, report: false }))).toEqual(['Pin', 'Reveal Test Run']);
    expect(offered(runRowContext({ pinned: true, running: true, report: true }))).toEqual(['Unpin', 'Open Mutation Report', 'Reveal Test Run']);
  });

  it('keeps the row commands out of the Command Palette: they need a row', () => {
    const palette = menus.commandPalette ?? [];
    for (const each of commands.filter((command) => command.command.startsWith(PREFIX) && command.command !== `${PREFIX}show`)) {
      expect(palette.find((entry) => entry.command === each.command)?.when, each.command).toBe('false');
    }
  });
});
