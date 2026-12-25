import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// Spec S15 criteria 1 and 8: «Mutation Runs» is the second view of the Mutations container, collapsed at first, with
// «No mutation runs yet.» while there is none (`B:279`).

interface View {
  readonly id: string;
  readonly name: string;
  readonly when?: string;
  readonly visibility?: string;
}

interface Manifest {
  readonly contributes: {
    readonly views: Readonly<Record<string, readonly View[]>>;
    readonly viewsWelcome: readonly { readonly view: string; readonly when?: string; readonly contents: string }[];
  };
}

const manifest = JSON.parse(readFileSync('package.json', 'utf8')) as Manifest;

describe('the «Mutation Runs» view (S15 criteria 1, 8)', () => {
  it('follows «Mutations» in the Mutations container, under testo.enabled, collapsed', () => {
    const views = manifest.contributes.views['testo-mutations'] ?? [];
    expect(views.map((view) => view.id)).toEqual(['testo.mutations', 'testo.mutationRuns']);
    expect(views[1]).toEqual({ id: 'testo.mutationRuns', name: 'Mutation Runs', when: 'testo.enabled', visibility: 'collapsed' });
  });

  it('says «No mutation runs yet.» while it has no row', () => {
    const welcome = manifest.contributes.viewsWelcome.filter((each) => each.view === 'testo.mutationRuns');
    expect(welcome).toEqual([{ view: 'testo.mutationRuns', when: 'testo.enabled', contents: 'No mutation runs yet.' }]);
  });
});
