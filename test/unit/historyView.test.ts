import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// S12 criterion 16: the history view sits in the Testo container, named «History», with its welcome text and every
// S7 title and item action.

interface View {
  readonly id: string;
  readonly name: string;
  readonly when?: string;
}

interface MenuEntry {
  readonly command?: string;
  readonly submenu?: string;
  readonly when?: string;
}

interface Manifest {
  readonly contributes: {
    readonly views: Readonly<Record<string, readonly View[]>>;
    readonly viewsWelcome: readonly { readonly view: string; readonly contents: string; readonly when?: string }[];
    readonly menus: Readonly<Record<string, readonly MenuEntry[]>>;
  };
}

const manifest = JSON.parse(readFileSync('package.json', 'utf8')) as Manifest;
const { views, viewsWelcome, menus } = manifest.contributes;

function containersOf(id: string): string[] {
  return Object.entries(views)
    .filter(([, list]) => list.some((view) => view.id === id))
    .map(([container]) => container);
}

function commandsIn(menu: string): string[] {
  return (menus[menu] ?? [])
    .filter((entry) => entry.when?.includes('view == testo.history') === true)
    .map((entry) => entry.command ?? entry.submenu ?? '');
}

describe('history view in the Testo container (S12 criterion 16)', () => {
  it('sits in the testo container only, last, named History, under testo.enabled', () => {
    expect(containersOf('testo.history')).toEqual(['testo']);
    const container = views['testo'] ?? [];
    expect(container.at(-1)).toEqual({ id: 'testo.history', name: 'History', when: 'testo.enabled' });
  });

  it('shows its welcome text while it has no run', () => {
    expect(viewsWelcome.filter((each) => each.view === 'testo.history')).toEqual([
      { view: 'testo.history', contents: 'No archived Testo runs yet — run some tests first', when: 'testo.enabled' },
    ]);
  });

  it('keeps the S7 title and item actions', () => {
    expect(commandsIn('view/title')).toEqual(['testo.history.import', 'testo.history.clear']);
    expect(new Set(commandsIn('view/item/context'))).toEqual(
      new Set([
        'testo.history.replay',
        'testo.history.repeat',
        // S13 criterion 10: «Rerun ▸» in place of the row menu's single Repeat Run, whose inline icon stays.
        'testo.rerunAs',
        'testo.mutate',
        'testo.mutationRuns',
        'testo.openMutationReport',
        'testo.history.keep',
        'testo.history.discard',
        'testo.history.lock',
        'testo.history.export',
        'testo.history.reveal',
      ]),
    );
  });
});
