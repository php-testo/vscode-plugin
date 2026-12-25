import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// S13 criteria 4–9: the commands of the Run All and Rerun split buttons, the native context menu of Run All, and
// Repeat Run in the Tests view title for a complete live run as for a replay.

interface MenuEntry {
  readonly command: string;
  readonly when?: string;
  readonly group?: string;
}

interface Manifest {
  readonly contributes: {
    readonly menus: Readonly<Record<string, readonly MenuEntry[]>>;
    readonly commands: readonly { readonly command: string; readonly title: string; readonly category?: string }[];
  };
}

const manifest = JSON.parse(readFileSync('package.json', 'utf8')) as Manifest;
const menu = (id: string): readonly MenuEntry[] => manifest.contributes.menus[id] ?? [];
const titleOf = (command: string): string | undefined => manifest.contributes.commands.find((each) => each.command === command)?.title;

const RUN_ALL = [
  ['testo.runAll.run', 'Run All Tests'],
  ['testo.runAll.debug', 'Debug All Tests'],
  ['testo.runAll.coverage', 'Run All Tests with Coverage'],
  ['testo.runAll.mutation', 'Run All Tests with Mutation'],
  ['testo.runAll.withConfiguration', 'Run All Tests with Configuration…'],
] as const;

const RERUN = [
  ['testo.rerun.run', 'Rerun'],
  ['testo.rerun.debug', 'Rerun with Debugger'],
  ['testo.rerun.coverage', 'Rerun with Coverage'],
  ['testo.rerun.mutation', 'Rerun with Mutation'],
] as const;

describe('Run All and Rerun in every mode (S13 criteria 4–9)', () => {
  it('contributes the commands of both split buttons, titled as their menu entries', () => {
    for (const [command, title] of [...RUN_ALL, ...RERUN]) {
      expect(titleOf(command), command).toBe(title);
    }
  });

  it('offers the five Run All entries, in order, in the native context menu of the Run All button (criterion 5)', () => {
    const entries = menu('webview/context').filter((each) => each.when?.includes('webviewSection == runAll') === true);

    expect(entries.map((each) => each.command)).toEqual(RUN_ALL.map(([command]) => command));
    for (const entry of entries) {
      expect(entry.when).toBe('testo.enabled && webviewId == testo.results && webviewSection == runAll');
    }
  });

  it('offers Repeat Run in the Tests view title for a complete live run as for a replay (criterion 9)', () => {
    const repeat = menu('view/title').find((each) => each.command === 'testo.history.repeat');

    expect(repeat?.when).toBe('testo.enabled && view == testo.results && (testo.panel.replay || testo.panel.complete)');
  });

  it('lists every new command in the command palette only while Testo is enabled', () => {
    const palette = menu('commandPalette');
    for (const [command] of [...RUN_ALL, ...RERUN]) {
      expect(palette.find((each) => each.command === command)?.when, command).toBe('testo.enabled');
    }
  });
});
