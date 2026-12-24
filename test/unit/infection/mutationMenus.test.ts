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
    readonly commands: readonly { readonly command: string }[];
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

describe('the commands of the Mutations view (spec S9, criteria 13-16)', () => {
  const mutationCommands = commands.map((each) => each.command).filter((id) => id.startsWith('testo.mutations.'));

  it('has its commands', () => {
    expect(mutationCommands.length).toBeGreaterThan(10);
  });

  it('puts each of them in the view title, a row menu or the Group By submenu', () => {
    const unreachable = mutationCommands.filter((id) => id !== 'testo.mutations.showDiff' && !reachable(id));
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

  it('offers Rerun Escaped Mutants only with an escaped mutant shown', () => {
    const entries = Object.values(menus).flat().filter((entry) => entry.command === 'testo.mutations.rerunEscaped' && entry.when !== 'false');
    expect(entries.length).toBeGreaterThan(0);
    for (const entry of entries) {
      expect(entry.when).toMatch(/testo\.mutations\.hasEscaped/);
    }
  });
});
