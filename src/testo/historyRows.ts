import type { HistoryProfile, Retention } from './retention';
import type { RunManifest } from './runManifest';

/** What the history view shows when there is no complete run (S7 criterion 12, `B:109`). */
export const HISTORY_EMPTY = 'No archived Testo runs yet — run some tests first';

/** The colour of a row's icon: a cancelled run is grey whatever its tests did (criterion 11). */
export type RunColour = 'passed' | 'failed' | 'cancelled';

/** One row of the history view (criterion 11); the icon is the run's profile id. */
export interface HistoryRow {
  readonly label: string;
  readonly description: string;
  readonly icon: HistoryProfile;
  readonly colour: RunColour;
}

/** The statuses a run counts as failed (`K:tests/console/TestoTestStatus.kt:35`). */
const PROBLEMS: ReadonlySet<string> = new Set(['failed', 'error', 'aborted']);

/** «N total, k failed», «N total, all passed» or «no tests» (`B:121-123`). */
export function runSummary(counts: Readonly<Record<string, number>> | undefined): string {
  const entries = Object.entries(counts ?? {});
  const total = entries.reduce((sum, [, count]) => sum + count, 0);
  if (total === 0) {
    return 'no tests';
  }
  const failed = entries.reduce((sum, [status, count]) => (PROBLEMS.has(status) ? sum + count : sum), 0);
  return failed > 0 ? `${String(total)} total, ${String(failed)} failed` : `${String(total)} total, all passed`;
}

/** Grey when cancelled, else S4's verdict; a run with no verdict is judged by its tests. */
export function runColour(manifest: RunManifest): RunColour {
  const verdict = manifest.verdict;
  if (manifest.cancelled === true || verdict === 'successCancelled' || verdict === 'failureCancelled') {
    return 'cancelled';
  }
  if (verdict !== undefined) {
    return verdict === 'failure' ? 'failed' : 'passed';
  }
  return Object.entries(manifest.counts ?? {}).some(([status, count]) => count > 0 && PROBLEMS.has(status)) ? 'failed' : 'passed';
}

/** The row of a complete run; [shown] when the panel shows it, [formatTime] writes its start time. */
export function historyRow(manifest: RunManifest, options: { readonly shown: boolean; readonly formatTime: (ms: number) => string }): HistoryRow {
  const parts = [options.formatTime(manifest.startedAt), runSummary(manifest.counts)];
  if (manifest.retention === 'locked') {
    parts.push('locked');
  }
  if (options.shown) {
    parts.push('shown');
  }
  return { label: manifest.label, description: parts.join(' · '), icon: manifest.profile, colour: runColour(manifest) };
}

/** The context keys of the panel title (criterion 19): whether it shows a run, a replay, and the retention checked. */
export interface PanelRunContext {
  readonly run: boolean;
  readonly replay: boolean;
  readonly retention: Retention;
}

/**
 * The panel title's context for the [shown] run whose `run.json` has [retention]; a run whose `run.json` is gone (deleted
 * outside, or by a cleanup) offers no run actions.
 */
export function panelRunContext(shown: { readonly replay: boolean } | undefined, retention: Retention | undefined): PanelRunContext {
  const run = shown !== undefined && retention !== undefined;
  return { run, replay: run && shown.replay, retention: retention ?? 'auto' };
}

/**
 * Whether «Mutate» is offered for a run (S13 criterion 19): a complete Coverage or Mutation run. A Run or Debug run
 * wrote no coverage, so it can never be mutated.
 */
export function isMutableRun(manifest: Pick<RunManifest, 'profile' | 'endedAt'> | undefined): boolean {
  return manifest?.endedAt !== undefined && (manifest.profile === 'coverage' || manifest.profile === 'mutation');
}

/**
 * The `contextValue` of a history row: `testoRun-<retention>`, then `-complete` once the run ended, `-mutable` when
 * {@link isMutableRun}, then `-report` when a mutation run of it wrote its HTML report (S9 criterion 2,
 * `KI:TestoMutationActions.kt:162,166`).
 */
export function runContextValue(manifest: Pick<RunManifest, 'retention' | 'endedAt' | 'profile'>, hasMutationReport: boolean): string {
  const complete = manifest.endedAt !== undefined;
  return `testoRun-${manifest.retention}${complete ? '-complete' : ''}${isMutableRun(manifest) ? '-mutable' : ''}${complete && hasMutationReport ? '-report' : ''}`;
}
