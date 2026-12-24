import { randomBytes } from 'node:crypto';
import { readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import * as path from 'node:path';
import type { ArchivedRun } from './retention';
import { readManifest, type ManifestRead } from './runManifest';

/** The name of a run's record in its folder (S5 criterion 5). */
export const RECORD = 'run.json';

/** A run id: a UTC time stamp to the millisecond, maybe with `-NN` for runs of one millisecond and `-N` for an import. */
const RUN_ID = /^\d{8}T\d{9}Z(-\d+)*$/;

/** The run ids of the folders in [runs]; a file or a folder whose name is no run id is left out. Throws when unreadable. */
export function runIdsIn(runs: string): string[] {
  return readdirSync(runs, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && RUN_ID.test(entry.name))
    .map((entry) => entry.name);
}

/** The run id stamp of a run started at [startedAt]: its UTC time to the millisecond, `YYYYMMDDTHHMMSSmmmZ`. */
export function runStamp(startedAt: number): string {
  return new Date(startedAt).toISOString().replace(/[-:]/g, '').replace('.', '');
}

/**
 * Writes [value] as JSON to [file] through a temporary file, so a reader never sees half of it; the temporary name is
 * unique, so two writers of one file never share it.
 */
export function writeAtomically(file: string, value: unknown): void {
  const temporary = `${file}.${randomBytes(6).toString('hex')}.tmp`;
  try {
    writeFileSync(temporary, JSON.stringify(value));
    renameSync(temporary, file);
  } catch (error) {
    rmSync(temporary, { force: true });
    throw error;
  }
}

export function reason(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export function readManifestFile(file: string): ManifestRead {
  try {
    return readManifest(readFileSync(file, 'utf8'));
  } catch {
    return { kind: 'invalid' };
  }
}

/** The `run.json` of the run folder [folder]. */
export function recordOf(folder: string): string {
  return path.join(folder, RECORD);
}

/**
 * Run [id] as retention sees it: undefined for a newer format, which this extension leaves alone; an unreadable
 * `run.json` makes an incomplete run started at the time its id names.
 */
export function archivedRun(id: string, read: ManifestRead): ArchivedRun | undefined {
  switch (read.kind) {
    case 'newer':
      return undefined;
    case 'invalid':
      return { id, startedAt: idTime(id), profile: 'run', complete: false, retention: 'auto', reportFolders: [] };
    case 'manifest': {
      const { manifest } = read;
      const reportFolders = (manifest.reports ?? []).map((report) => report.folder);
      return { id, startedAt: manifest.startedAt, profile: manifest.profile, complete: read.complete, retention: manifest.retention, reportFolders };
    }
  }
}

/** The start time run id [id] names, or 0 when it names none. */
function idTime(id: string): number {
  const match = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})(\d{3})Z/.exec(id);
  if (match === null) {
    return 0;
  }
  const [year, month, day, hour, minute, second, ms] = match.slice(1).map(Number) as [number, number, number, number, number, number, number];
  return Date.UTC(year, month - 1, day, hour, minute, second, ms);
}
