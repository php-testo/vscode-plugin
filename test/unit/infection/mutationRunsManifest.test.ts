import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// Spec S15 criteria 1 and 8: «Mutation Runs» is a view of the Mutations container, with «No mutation runs yet.» while
// there is none (`B:279`). Spec S17 criteria 1 and 9: «Infection Options» comes first, collapsed; «Mutation Runs» is
// expanded. Spec S18 criterion 1: «Mutant Diff» follows «Mutations».

interface View {
  readonly id: string;
  readonly name: string;
  readonly type?: string;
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

describe('the «Mutation Runs» view (S15 criteria 1, 8; S17 criteria 1, 9; S18 criterion 1)', () => {
  it('holds «Infection Options», «Mutations», «Mutant Diff» and «Mutation Runs» in the Mutations container, in this order', () => {
    const views = manifest.contributes.views['testo-mutations'] ?? [];
    expect(views.map((view) => view.id)).toEqual(['testo.infectionOptions', 'testo.mutations', 'testo.mutantDiff', 'testo.mutationRuns']);
  });

  it('has «Infection Options» as a collapsed webview under testo.enabled', () => {
    const views = manifest.contributes.views['testo-mutations'] ?? [];
    expect(views[0]).toEqual({ id: 'testo.infectionOptions', name: 'Infection Options', type: 'webview', visibility: 'collapsed', when: 'testo.enabled' });
  });

  it('has «Mutation Runs» expanded, under testo.enabled', () => {
    const views = manifest.contributes.views['testo-mutations'] ?? [];
    expect(views[3]).toEqual({ id: 'testo.mutationRuns', name: 'Mutation Runs', when: 'testo.enabled' });
  });

  it('says «No mutation runs yet.» while it has no row', () => {
    const welcome = manifest.contributes.viewsWelcome.filter((each) => each.view === 'testo.mutationRuns');
    expect(welcome).toEqual([{ view: 'testo.mutationRuns', when: 'testo.enabled', contents: 'No mutation runs yet.' }]);
  });
});
