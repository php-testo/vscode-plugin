import { describe, expect, it } from 'vitest';
import type { Mutant } from '../../../src/testo/infection/model';
import { diffMode, mutantDiffState, mutantDiffView, selectedMutant, shownMutant, viewChanges, type MutantDiffState } from '../../../src/testo/infection/mutantDiffPage';

// Spec S18 criteria 2–4: what the «Mutant Diff» view shows for the selection of «Mutations».

function mutant(overrides: Partial<Mutant> = {}): Mutant {
  return {
    nodeId: 'm1',
    file: '/app/src/Math.php',
    mutatorClass: 'Infection\\Mutator\\Arithmetic\\Plus',
    mutator: 'Plus',
    hash: 'abc',
    finished: true,
    status: 'escaped',
    original: '{\n    return $a + $b;\n}\n',
    mutated: '{\n    return $a - $b;\n}\n',
    firstLine: 4,
    ...overrides,
  };
}

const row = (each: Mutant) => ({ kind: 'mutant' as const, mutant: each });
const fileName = (file: string): string => file.slice(file.lastIndexOf('/') + 1);

describe('the mutant the view shows (criteria 2, 3)', () => {
  it('is the one selected mutant row', () => {
    const one = mutant();
    expect(shownMutant([row(one)])).toBe(one);
  });

  it('is none while nothing, several rows, or a file or group row is selected', () => {
    expect(shownMutant([])).toBeUndefined();
    expect(shownMutant([row(mutant()), row(mutant({ nodeId: 'm2' }))])).toBeUndefined();
    expect(shownMutant([{ kind: 'file' }])).toBeUndefined();
    expect(shownMutant([{ kind: 'group' }])).toBeUndefined();
  });
});

describe('the selected mutant as the shown run holds it now (criteria 2, 3)', () => {
  it('is the shown run\'s mutant of the selected row\'s node, with its code as it is now', () => {
    const selected = mutant({ finished: false });
    delete selected.status;
    delete selected.original;
    const now = mutant();
    expect(selectedMutant([row(selected)], [mutant({ nodeId: 'm0' }), now])).toBe(now);
  });

  it('is none once another run is shown, or no run is', () => {
    expect(selectedMutant([row(mutant())], [mutant({ nodeId: 'm2' })])).toBeUndefined();
    expect(selectedMutant([row(mutant())], undefined)).toBeUndefined();
  });

  it('is none while the selection is not one mutant row', () => {
    expect(selectedMutant([row(mutant()), row(mutant({ nodeId: 'm2' }))], [mutant()])).toBeUndefined();
  });
});

describe('the view\'s state and its title\'s context (criteria 2–6)', () => {
  const contextOf = (): string => 'testoMutant.applyEscaped';

  it('shows a mutant with known code, with its row context for Apply and Revert', () => {
    const state = mutantDiffState(mutant(), 'unified', fileName, contextOf);
    expect([state.mode, state.shown, state.context, state.content.kind]).toEqual(['unified', true, 'testoMutant.applyEscaped', 'diff']);
  });

  it('shows nothing, and offers neither Apply nor Revert, while the code is not known or no mutant is selected', () => {
    const pending = mutant();
    delete pending.mutated;
    for (const each of [pending, undefined]) {
      const state = mutantDiffState(each, 'sideBySide', fileName, contextOf);
      expect([state.mode, state.shown, state.context, state.content.kind]).toEqual(['sideBySide', false, '', 'text']);
    }
  });
});

describe('what an update changes (review of #684: a live run redraws the tree every 500 ms)', () => {
  const contextOf = (): string => 'testoMutant';
  const state = (each: Mutant | undefined, mode: 'unified' | 'sideBySide' = 'unified'): MutantDiffState => mutantDiffState(each, mode, fileName, contextOf);

  it('posts and sets the contexts the first time', () => {
    expect(viewChanges(undefined, state(mutant()))).toEqual({ post: true, contexts: true });
  });

  it('does neither while the same mutant shows the same code, so a selection in the page is kept', () => {
    expect(viewChanges(state(mutant()), state(mutant()))).toEqual({ post: false, contexts: false });
  });

  it('posts once the code arrives or another mutant is selected', () => {
    const pending = mutant();
    delete pending.original;
    expect(viewChanges(state(pending), state(mutant())).post).toBe(true);
    expect(viewChanges(state(mutant()), state(mutant({ mutated: '{\n    return $a * $b;\n}\n' }))).post).toBe(true);
  });

  it('sets the contexts, and posts nothing, when only the row context changes', () => {
    const before = mutantDiffState(mutant(), 'unified', fileName, () => 'testoMutant.applyEscaped');
    const after = mutantDiffState(mutant(), 'unified', fileName, () => 'testoMutant.revert');
    expect(viewChanges(before, after)).toEqual({ post: false, contexts: true });
  });

  it('posts and sets the contexts when the mode changes', () => {
    expect(viewChanges(state(mutant()), state(mutant(), 'sideBySide'))).toEqual({ post: true, contexts: true });
  });
});

describe('what the view shows (criteria 2–4)', () => {
  it('shows the diff of the mutant, titled «<mutator> · <file name>», in the chosen mode', () => {
    const one = mutant();
    expect(mutantDiffView(one, 'sideBySide', fileName)).toEqual({
      kind: 'diff',
      title: 'Plus · Math.php',
      mode: 'sideBySide',
      diff: {
        unified: [
          { kind: 'same', text: '{', original: 4, mutated: 4 },
          { kind: 'removed', text: '    return $a + $b;', original: 5, mark: { start: 14, end: 15 } },
          { kind: 'added', text: '    return $a - $b;', mutated: 5, mark: { start: 14, end: 15 } },
          { kind: 'same', text: '}', original: 6, mutated: 6 },
        ],
        sideBySide: [
          { original: { number: 4, text: '{', kind: 'same' }, mutated: { number: 4, text: '{', kind: 'same' } },
          {
            original: { number: 5, text: '    return $a + $b;', kind: 'removed', mark: { start: 14, end: 15 } },
            mutated: { number: 5, text: '    return $a - $b;', kind: 'added', mark: { start: 14, end: 15 } },
          },
          { original: { number: 6, text: '}', kind: 'same' }, mutated: { number: 6, text: '}', kind: 'same' } },
        ],
      },
    });
  });

  it('asks for a selection while no mutant is shown', () => {
    expect(mutantDiffView(undefined, 'unified', fileName)).toEqual({ kind: 'text', text: 'Select a mutant to see what it changes.' });
  });

  it('says the code comes later while the mutant\'s code is not known', () => {
    const pending = mutant();
    delete pending.original;
    delete pending.mutated;
    expect(mutantDiffView(pending, 'unified', fileName)).toEqual({ kind: 'text', text: 'The code of this mutant arrives once Infection finishes.' });
  });
});

describe('the stored mode (criterion 4)', () => {
  it('is unified first, and read back as stored', () => {
    expect(diffMode(undefined)).toBe('unified');
    expect(diffMode('sideBySide')).toBe('sideBySide');
    expect(diffMode('unified')).toBe('unified');
    expect(diffMode('inline')).toBe('unified');
  });
});
