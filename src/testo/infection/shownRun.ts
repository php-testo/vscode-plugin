import type { ArchivedMutationRun } from './archive';
import type { MutationRunResult } from './launch';
import type { MutationRun } from './model';
import type { EndNotice } from './runEnd';
import type { MutationRowIcon } from './view';
import { failedSummary, summaryText } from './viewText';

/** The mutation run the Mutations view shows, live or read from the archive. */
export interface ShownMutationRun {
  readonly dir: string;
  readonly run: MutationRun;
  readonly startedAt: number;
  /** When it ended; undefined while Infection runs, and for an archived run that recorded no end. */
  readonly finishedAt?: number;
  /** Host path by interpreter path; a path missing from it is the host path itself. */
  readonly localPaths: ReadonlyMap<string, string>;
  /** SHA-256 of each file when it was mutated, by interpreter path. */
  readonly fingerprints: ReadonlyMap<string, string>;
  /** Why it failed (criterion 12), and whether it is left out of the history. */
  readonly failure?: { readonly detail: string; readonly discarded: boolean };
  /** B:300 while a stop could not be confirmed (criterion 9). */
  readonly unconfirmed?: string;
  /** Ends Infection, while it runs or its stop is unconfirmed (criterion 9). */
  readonly stop?: () => Promise<unknown>;
}

/** The run of [archived] as the view shows it. */
export function shownFromArchive(archived: ArchivedMutationRun): ShownMutationRun {
  const { info } = archived;
  return {
    dir: archived.dir,
    run: archived.run,
    startedAt: info.startedAt,
    ...(info.finishedAt === undefined || info.finishedAt <= 0 ? {} : { finishedAt: info.finishedAt }),
    localPaths: info.localPaths,
    fingerprints: info.fingerprints,
  };
}

/**
 * The run in [dir] once Infection ended with [result] and [notice]. After a stop that could not be confirmed it keeps
 * [stop], as B:300 tells the user to use Stop again (`KI:TestoMutationPanel.kt:270-272`).
 */
export function endedRun(dir: string, result: MutationRunResult, notice: EndNotice, stop: () => Promise<unknown>, now: () => number): ShownMutationRun {
  const unconfirmed = result.outcome.kind === 'unconfirmed';
  return {
    dir,
    run: result.run,
    startedAt: result.info.startedAt,
    finishedAt: result.info.finishedAt ?? now(),
    localPaths: result.info.localPaths,
    fingerprints: result.info.fingerprints,
    ...(notice.failure === undefined ? {} : { failure: notice.failure }),
    ...(unconfirmed ? { unconfirmed: notice.text, stop } : {}),
  };
}

/** Whether Infection is still mutating [shown]: live, not merely waiting for a confirmed stop. */
export function isRunning(shown: ShownMutationRun | undefined): boolean {
  return shown?.stop !== undefined && shown.finishedAt === undefined;
}

/**
 * Whether finished mutants of [shown] can be rerun now (criteria 18, 24): not while Infection mutates it or its stop is
 * unconfirmed (criterion 9), nor while [rerunning] another rerun of it (`KI:TestoMutationEditorMarks.kt:242`).
 */
export function canRerun(shown: ShownMutationRun, rerunning: boolean): boolean {
  return shown.stop === undefined && !rerunning;
}

/** The view message (criteria 9, 12, 14): an unconfirmed stop first, then a failure, else the score. */
export function viewMessage(shown: ShownMutationRun, now: number): string {
  if (shown.unconfirmed !== undefined) {
    return shown.unconfirmed;
  }
  if (shown.failure !== undefined) {
    return failedSummary(shown.failure.detail, shown.run.log() !== '', shown.failure.discarded);
  }
  const end = shown.finishedAt ?? (isRunning(shown) ? now : undefined);
  return summaryText(shown.run, end === undefined ? undefined : end - shown.startedAt);
}

const STATUS_ICONS: Readonly<Record<Exclude<MutationRowIcon, 'running' | 'file' | 'mutator'>, string>> = {
  killed: 'passed',
  killedBySa: 'passed',
  escaped: 'failed',
  timedOut: 'risky',
  error: 'error',
  syntaxError: 'error',
  notCovered: 'cancelled',
  skipped: 'skipped',
  ignored: 'skipped',
  unfinished: 'aborted',
};

/** The panel's status SVG (without `.svg`) of a mutant row (`TestoMutationModel.kt:15-24`). */
export function statusIcon(icon: Exclude<MutationRowIcon, 'running' | 'file' | 'mutator'>): string {
  return STATUS_ICONS[icon];
}

/** The mutators of [run], sorted, as «Filter by Mutator» lists them (criterion 14). */
export function mutatorsOf(run: MutationRun): string[] {
  return [...new Set(run.mutants.map((each) => each.mutator))].sort();
}

/** The mutators of [all] left unchecked when [kept] are checked. */
export function hiddenMutators(all: readonly string[], kept: Iterable<string>): Set<string> {
  const checked = new Set(kept);
  return new Set(all.filter((each) => !checked.has(each)));
}
