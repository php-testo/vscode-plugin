/** The profile id of a run (S7 criterion 2). */
export type HistoryProfile = 'run' | 'debug' | 'coverage' | 'mutation';

/** What a run keeps of itself: `auto` under the newest-runs rule, `discard` gone at the next cleanup, `locked` never. */
export type Retention = 'auto' | 'discard' | 'locked';

/** A run folder as retention sees it. */
export interface ArchivedRun {
  readonly id: string;
  /** The start time in milliseconds since the epoch. */
  readonly startedAt: number;
  readonly profile: HistoryProfile;
  /** Whether `run.json` has `endedAt` (criterion 3). */
  readonly complete: boolean;
  readonly retention: Retention;
  /** The workspace folders of the reports `run.json` lists. */
  readonly reportFolders: readonly string[];
}

/** How long an incomplete run that is not in progress stays (criterion 7). */
const ORPHAN_AGE = 24 * 3_600_000;

/**
 * The ids of the [runs] a cleanup deletes (criteria 7, 10): complete `discard` runs, incomplete ones not in progress
 * older than 24 hours, and complete `auto` runs beyond the newest [keep]; never a locked run, a run in progress, or a
 * workspace folder's newest coverage or mutation run that lists a report, which takes none of the newest places.
 */
export function runsToDelete(
  runs: readonly ArchivedRun[],
  options: { readonly keep: number; readonly now: number; readonly inProgress: ReadonlySet<string> },
): string[] {
  const newestFirst = [...runs].sort((a, b) => b.startedAt - a.startedAt);
  const protectedIds = new Set([...options.inProgress, ...keptReportRuns(newestFirst)]);
  let places = options.keep;
  return newestFirst.flatMap((run): string[] => {
    if (protectedIds.has(run.id) || run.retention === 'locked') {
      return [];
    }
    if (!run.complete) {
      return options.now - run.startedAt > ORPHAN_AGE ? [run.id] : [];
    }
    if (run.retention === 'discard') {
      return [run.id];
    }
    return places-- > 0 ? [] : [run.id];
  });
}

/** For each workspace folder, the newest complete coverage or mutation run that lists a report of it (criterion 10). */
export function keptReportRuns(newestFirst: readonly ArchivedRun[]): string[] {
  const kept = new Map<string, string>();
  for (const run of newestFirst) {
    if (!run.complete || (run.profile !== 'coverage' && run.profile !== 'mutation')) {
      continue;
    }
    for (const folder of run.reportFolders) {
      if (!kept.has(folder)) {
        kept.set(folder, run.id);
      }
    }
  }
  return [...kept.values()];
}

/** The runs `testo.history.keep` keeps besides locked ones: [raw] when it is a whole number from 1, else 10 (criterion 27). */
export function historyKeep(raw: unknown): number {
  return typeof raw === 'number' && Number.isInteger(raw) && raw >= 1 ? raw : 10;
}
