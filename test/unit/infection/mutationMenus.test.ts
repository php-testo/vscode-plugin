import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// #556 point 5 (finding 12 of S9.2): the commands of the Mutations view are not only registered but reachable, from
// the view's title, a row's context menu or the Group By submenu. Show Diff runs on a row's click instead.

interface MenuEntry {
  readonly command?: string;
  readonly submenu?: string;
  readonly when?: string;
}

interface Manifest {
  readonly contributes: {
    readonly commands: readonly { readonly command: string; readonly title?: string; readonly enablement?: string }[];
    readonly menus: Readonly<Record<string, readonly MenuEntry[]>>;
  };
}

const manifest = JSON.parse(readFileSync('package.json', 'utf8')) as Manifest;
const { commands, menus } = manifest.contributes;

/** The submenus the Mutations view shows. */
const viewSubmenus = new Set(
  Object.entries(menus)
    .filter(([place]) => place === 'view/title' || place === 'view/item/context')
    .flatMap(([, entries]) => entries.filter((entry) => entry.submenu !== undefined && /view == testo\.mutations\b/.test(entry.when ?? '')))
    .map((entry) => entry.submenu),
);

function reachable(command: string): boolean {
  return Object.entries(menus).some(([place, entries]) =>
    entries.some((entry) => {
      if (entry.command !== command) {
        return false;
      }
      if (place === 'view/title' || place === 'view/item/context') {
        return /view == testo\.mutations\b/.test(entry.when ?? '');
      }
      return viewSubmenus.has(place);
    }),
  );
}

/** Show Diff has no menu entry: «Open Diff in Editor» of «Mutant Diff» opens the same diff (spec S18, criterion 6). */
const SHOW_DIFF = 'testo.mutations.showDiff';

/** The commands of a marked line's hover and Code Actions (criterion 24): they take a run folder and node ids, not a row. */
const LINE_COMMANDS = ['testo.mutations.revealMutant', 'testo.mutations.rerunLine', 'testo.mutations.applyMutant', 'testo.mutations.ignoreMutant'];

/** «Mutants on This Line…» of the line-number menu (spec S18, criterion 10): it takes the menu's line, not a row. */
const LINE_NUMBER_COMMAND = 'testo.mutations.lineMutants';

describe('the commands of the Mutations view (spec S9, criteria 13-16)', () => {
  const mutationCommands = commands.map((each) => each.command).filter((id) => id.startsWith('testo.mutations.'));

  it('has its commands', () => {
    expect(mutationCommands.length).toBeGreaterThan(10);
  });

  it('puts each of them in the view title, a row menu or the Group By submenu', () => {
    const unreachable = mutationCommands.filter((id) => id !== SHOW_DIFF && !LINE_COMMANDS.includes(id) && id !== LINE_NUMBER_COMMAND && !reachable(id));
    expect(unreachable).toEqual([]);
  });
});

// Criterion 22: «Tests» is for one mutant (`KI:TestoMutationActions.kt:360`, `singleOrNull`); «Copy Mutation ID» takes
// every selected mutant (`KI:TestoMutationActions.kt:183-190`).
describe('Tests and Copy Mutation ID of a mutant row (spec S9, criterion 22)', () => {
  const rowEntry = (command: string): MenuEntry | undefined => menus['view/item/context']?.find((entry) => entry.command === command);

  it('offers Tests on one mutant row only', () => {
    expect(rowEntry('testo.mutations.tests')?.when).toMatch(/viewItem =~ \/\^testoMutant\/ && !listMultiSelection/);
  });

  it('offers Copy Mutation ID on mutant rows, a multiple selection too', () => {
    const when = rowEntry('testo.mutations.copyId')?.when ?? '';
    expect(when).toMatch(/viewItem =~ \/\^testoMutant\//);
    expect(when).not.toMatch(/listMultiSelection/);
  });
});

// #508 review of S9.4, point 6: what IDEA disables is not offered. Apply, Revert and Ignore change one mutant
// (`singleOrNull`); Rerun Escaped Mutants needs an escaped mutant (`KI:TestoMutationActions.kt:116-117`).
describe('menus that need one mutant or an escaped one (spec S9, criteria 18, 20, 21)', () => {
  const rowEntries = (command: string): readonly MenuEntry[] => (menus['view/item/context'] ?? []).filter((entry) => entry.command === command);

  it.each(['testo.mutations.apply', 'testo.mutations.revert', 'testo.mutations.ignore'])('offers %s on one row only', (command) => {
    const entries = rowEntries(command);
    expect(entries.length).toBeGreaterThan(0);
    for (const entry of entries) {
      expect(entry.when).toMatch(/!listMultiSelection/);
    }
  });

  // #564, point 6: Apply stays on a row whose statement is already ignored; Ignore does not.
  it('offers Apply on an ignored statement and Ignore only on one that is not', () => {
    expect(rowEntries('testo.mutations.apply').map((entry) => entry.when)).toEqual([expect.stringMatching(/viewItem =~ \/\^testoMutant\\.apply\//)]);
    expect(rowEntries('testo.mutations.ignore').map((entry) => entry.when)).toEqual([expect.stringMatching(/viewItem == testoMutant\.apply &&/)]);
  });

  it('offers Rerun Escaped Mutants only with an escaped mutant shown', () => {
    const entries = Object.values(menus).flat().filter((entry) => entry.command === 'testo.mutations.rerunEscaped' && entry.when !== 'false');
    expect(entries.length).toBeGreaterThan(0);
    for (const entry of entries) {
      expect(entry.when).toMatch(/testo\.mutations\.hasEscaped/);
    }
  });
});

// Criterion 23: «Show Mutants in Editor» is a switch in the view title with per-status toggles
// (`KI:TestoMutationActions.kt:408-455`); the commands of a marked line are not for the palette.
describe('the editor marks switch (spec S9, criteria 23, 24)', () => {
  const titleWhen = (command: string): string | undefined => menus['view/title']?.find((entry) => entry.command === command)?.when;
  const paletteWhen = (command: string): string | undefined => menus.commandPalette?.find((entry) => entry.command === command)?.when;

  it('shows one of Show and Hide Mutants in Editor in the view title, by the switch', () => {
    expect(titleWhen('testo.mutations.showMarks')).toMatch(/view == testo\.mutations && !testo\.mutations\.editorMarks/);
    expect(titleWhen('testo.mutations.hideMarks')).toMatch(/view == testo\.mutations && testo\.mutations\.editorMarks/);
    expect(titleWhen('testo.mutations.markStatuses')).toMatch(/view == testo\.mutations/);
  });

  it.each(LINE_COMMANDS)('keeps %s out of the palette', (command) => {
    expect(commands.some((each) => each.command === command)).toBe(true);
    expect(paletteWhen(command)).toBe('false');
  });
});

describe('Mutate a file or folder (spec S9, criterion 2)', () => {
  const whenOf = (place: string, command: string): string | undefined => menus[place]?.find((entry) => entry.command === command)?.when;

  it('shows in the editor and Explorer menus only where the source run covers the file or folder', () => {
    expect(whenOf('editor/context', 'testo.mutateFile')).toBe('testo.enabled && resourcePath in testo.mutate.targets');
    expect(whenOf('explorer/context', 'testo.mutateFile')).toBe('testo.enabled && !explorerResourceIsFolder && resourcePath in testo.mutate.targets');
    expect(whenOf('explorer/context', 'testo.mutateFolder')).toBe('testo.enabled && explorerResourceIsFolder && resourcePath in testo.mutate.targets');
  });

  it('is disabled while the source run is busy', () => {
    for (const id of ['testo.mutateFile', 'testo.mutateFolder']) {
      expect(commands.find((each) => each.command === id)?.enablement).toBe('resourcePath not in testo.mutate.busy');
    }
  });
});

// Spec S18, criterion 10 and assumption 4: VS Code opens `editor/lineNumber/context` with `editorLineNumber` set to the
// line's number; `in` matches it against the numbers of the active editor's marked lines.
describe('Mutants on This Line… in the line-number menu (spec S18, criterion 10)', () => {
  it('is a command titled as in the spec, kept out of the palette', () => {
    expect(commands.find((each) => each.command === LINE_NUMBER_COMMAND)).toMatchObject({ title: 'Mutants on This Line…' });
    expect(menus.commandPalette?.find((entry) => entry.command === LINE_NUMBER_COMMAND)?.when).toBe('false');
  });

  it('shows on a marked line number only', () => {
    expect(menus['editor/lineNumber/context']?.filter((entry) => entry.command === LINE_NUMBER_COMMAND).map((entry) => entry.when))
      .toEqual(['testo.enabled && editorLineNumber in testo.mutations.markedLines']);
  });
});
