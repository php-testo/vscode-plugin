import type { Mutant } from './model';
import { snippetDiff, type SnippetDiff } from './snippetDiff';

/** How the «Mutant Diff» view draws a diff (spec S18, criterion 4). */
export type DiffMode = 'unified' | 'sideBySide';

/** What the «Mutant Diff» view shows (spec S18, criteria 2, 3). */
export type MutantDiffContent =
  | { readonly kind: 'text'; readonly text: string }
  | { readonly kind: 'diff'; readonly title: string; readonly mode: DiffMode; readonly diff: SnippetDiff };

/** A message the host posts to the view's page. */
export interface MutantDiffHostMessage {
  readonly type: 'view';
  readonly view: MutantDiffContent;
}

/** The page posts `ready` once it listens, so the host's first view is not lost. */
export interface MutantDiffPageMessage {
  readonly type: 'ready';
}

export const SELECT_TEXT = 'Select a mutant to see what it changes.';
export const PENDING_TEXT = 'The code of this mutant arrives once Infection finishes.';

/** The mutant of a selection of «Mutations» that is exactly one mutant row. */
export function shownMutant(selection: readonly { readonly kind: string }[]): Mutant | undefined {
  const only = selection.length === 1 ? selection[0] : undefined;
  return only !== undefined && isMutantRow(only) ? only.mutant : undefined;
}

/** A row of «Mutations» of kind `mutant` carries its mutant (`MutationViewRow`). */
function isMutantRow(row: { readonly kind: string }): row is { readonly kind: 'mutant'; readonly mutant: Mutant } {
  return row.kind === 'mutant';
}

/** The mutant of [selection] as [mutants], the shown run's, hold it now; none once another run is shown, or none is. */
export function selectedMutant(selection: readonly { readonly kind: string }[], mutants: readonly Mutant[] | undefined): Mutant | undefined {
  const selected = shownMutant(selection);
  return selected === undefined ? undefined : mutants?.find((each) => each.nodeId === selected.nodeId);
}

/** What the view shows and what its title offers (spec S18, criteria 2–6). */
export interface MutantDiffState {
  readonly content: MutantDiffContent;
  readonly mode: DiffMode;
  /** Whether a diff is shown: «Open Diff in Editor» (criterion 6). */
  readonly shown: boolean;
  /** The shown mutant's row context, empty while none is shown: «Apply» or «Revert» (criterion 5). */
  readonly context: string;
}

/** The state of the view for [mutant]; [contextOf] gives a mutant's row context in «Mutations». */
export function mutantDiffState(mutant: Mutant | undefined, mode: DiffMode, fileName: (file: string) => string, contextOf: (mutant: Mutant) => string): MutantDiffState {
  const content = mutantDiffView(mutant, mode, fileName);
  const shown = content.kind === 'diff' && mutant !== undefined;
  return { content, mode, shown, context: shown ? contextOf(mutant) : '' };
}

/**
 * What going from [before] to [after] needs: a post to the page, new context keys. An unchanged diff is not posted
 * again, so a live run's redraws keep a selection in the page (IDEA skips it too, `KI:TestoMutationPanel.kt:313-320`).
 */
export function viewChanges(before: MutantDiffState | undefined, after: MutantDiffState): { readonly post: boolean; readonly contexts: boolean } {
  if (before === undefined) {
    return { post: true, contexts: true };
  }
  return {
    post: JSON.stringify(before.content) !== JSON.stringify(after.content),
    contexts: before.mode !== after.mode || before.shown !== after.shown || before.context !== after.context,
  };
}

/** The view of [mutant], or the text standing in for it; [fileName] names the mutant's file. */
export function mutantDiffView(mutant: Mutant | undefined, mode: DiffMode, fileName: (file: string) => string): MutantDiffContent {
  if (mutant === undefined) {
    return { kind: 'text', text: SELECT_TEXT };
  }
  if (mutant.original === undefined || mutant.mutated === undefined) {
    return { kind: 'text', text: PENDING_TEXT };
  }
  return { kind: 'diff', title: `${mutant.mutator} · ${fileName(mutant.file)}`, mode, diff: snippetDiff(mutant.original, mutant.mutated, mutant.firstLine) };
}

/** The mode stored in the extension's state; unified until one is chosen. */
export function diffMode(stored: unknown): DiffMode {
  return stored === 'sideBySide' ? 'sideBySide' : 'unified';
}

export function isPageMessage(value: unknown): value is MutantDiffPageMessage {
  return typeof value === 'object' && value !== null && (value as { readonly type?: unknown }).type === 'ready';
}
