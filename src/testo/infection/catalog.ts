import * as path from 'node:path';
import { runColour, type RunColour } from '../historyRows';
import type { ListedRun } from '../runFolders';
import { processRoots, readSummary, type MutationArchive } from './archive';
import { HTML_REPORT } from './launch';
import type { PickerRun } from './viewText';

/** A kept mutation run of a Testo run in the history. */
export interface CatalogEntry {
  readonly dir: string;
  readonly testoRunId: string;
  readonly processIndex: number;
  readonly startedAt: number;
  readonly picker: PickerRun;
}

const VERDICTS: Readonly<Record<RunColour, string>> = { passed: 'Passed', failed: 'Failed', cancelled: 'Cancelled' };

/**
 * The kept mutation runs of [runs] (spec S9, criterion 15): every process's, oldest first within a process, with what
 * «Select Mutation Run…» shows of each.
 */
export function mutationCatalog(runs: readonly ListedRun[], archive: Pick<MutationArchive, 'runs'>): CatalogEntry[] {
  return runs.flatMap((testoRun) =>
    processRoots(testoRun.path).flatMap((root) => {
      const processIndex = Number(path.basename(path.dirname(root)).slice(1));
      return archive.runs(root).flatMap((dir): CatalogEntry[] => {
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
        return [{ dir, testoRunId: testoRun.id, processIndex, startedAt: summary.startedAt, picker }];
      });
    }),
  );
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
