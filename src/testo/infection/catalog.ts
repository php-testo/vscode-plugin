import * as path from 'node:path';
import { runColour, type RunColour } from '../historyRows';
import type { ListedRun } from '../runFolders';
import { processRoots, readSummary, type MutationArchive } from './archive';
import { HTML_REPORT } from './launch';
import type { MutationRun } from './model';
import { isUnder } from './runFiles';
import { mutationOutcome, type PickerRun } from './viewText';

/** A kept mutation run of a Testo run in the history. */
export interface CatalogEntry {
  readonly dir: string;
  readonly testoRunId: string;
  readonly processIndex: number;
  readonly startedAt: number;
  readonly picker: PickerRun;
  /** How a kept run ended; undefined while it runs (spec S15, criterion 2). */
  readonly outcome?: RunColour;
}

/** A mutation run Infection is still writing: no summary yet, its progress read from the stream. */
export interface LiveCatalogRun {
  readonly dir: string;
  readonly run: Pick<MutationRun, 'expected' | 'mutants' | 'finishedCount' | 'score'>;
  readonly startedAt: number;
}

const VERDICTS: Readonly<Record<RunColour, string>> = { passed: 'Passed', failed: 'Failed', cancelled: 'Cancelled' };

/**
 * The kept mutation runs of [runs] (spec S9, criterion 15): every process's, oldest first within a process, with what
 * «Select Mutation Run…» shows of each; then the [live] runs of those Testo runs, running, as of [now].
 */
export function mutationCatalog(
  runs: readonly ListedRun[],
  archive: Pick<MutationArchive, 'runs'>,
  live: readonly LiveCatalogRun[] = [],
  now: number = Date.now(),
): CatalogEntry[] {
  const liveDirs = new Set(live.map((each) => path.resolve(each.dir)));
  const kept = runs.flatMap((testoRun) =>
    processRoots(testoRun.path).flatMap((root) => {
      const processIndex = Number(path.basename(path.dirname(root)).slice(1));
      return archive.runs(root).flatMap((dir): CatalogEntry[] => {
        if (liveDirs.has(path.resolve(dir))) {
          return [];
        }
        const summary = readSummary(dir);
        if (summary === undefined) {
          return [];
        }
        const picker: PickerRun = {
          testoRun: testoRun.manifest.label,
          verdict: VERDICTS[runColour(testoRun.manifest)],
          ...(summary.msi === null ? {} : { msi: summary.msi }),
          finished: summary.mutants,
          mutants: summary.mutants,
          escaped: summary.escaped,
          elapsedMs: summary.finishedAt > 0 ? summary.finishedAt - summary.startedAt : 0,
        };
        return [{ dir, testoRunId: testoRun.id, processIndex, startedAt: summary.startedAt, picker, outcome: mutationOutcome(summary) }];
      });
    }),
  );
  return [...kept, ...live.flatMap((each) => liveEntry(each, runs, now))];
}

function liveEntry(live: LiveCatalogRun, runs: readonly ListedRun[], now: number): CatalogEntry[] {
  const testoRun = runs.find((each) => isUnder(live.dir, each.path));
  if (testoRun === undefined) {
    return [];
  }
  const processFolder = path.relative(testoRun.path, live.dir).split(path.sep)[0] ?? '';
  const picker: PickerRun = {
    testoRun: testoRun.manifest.label,
    verdict: VERDICTS[runColour(testoRun.manifest)],
    running: true,
    finished: live.run.finishedCount(),
    mutants: Math.max(live.run.expected, live.run.mutants.length),
    escaped: live.run.score().escaped,
    elapsedMs: now - live.startedAt,
  };
  return [{ dir: live.dir, testoRunId: testoRun.id, processIndex: Number(processFolder.slice(1)), startedAt: live.startedAt, picker }];
}

/** The entries of [entries] that mutate the Testo run [testoRunId] (criterion 2, «Mutation Runs…» of a run). */
export function runEntries(entries: readonly CatalogEntry[], testoRunId: string): CatalogEntry[] {
  return entries.filter((entry) => entry.testoRunId === testoRunId);
}

/** The HTML report of the newest mutation run of [testoRunId] that wrote one (criterion 2, «Open Mutation Report»). */
export function latestReport(entries: readonly CatalogEntry[], testoRunId: string, isFile: (file: string) => boolean): string | undefined {
  return runEntries(entries, testoRunId)
    .sort((a, b) => b.startedAt - a.startedAt)
    .map((entry) => path.join(entry.dir, HTML_REPORT))
    .find(isFile);
}
