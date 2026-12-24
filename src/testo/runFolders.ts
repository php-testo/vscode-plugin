import { mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import * as path from 'node:path';
import { normalizePath } from './locationHint';
import { copyReports } from './reportCopies';
import { runsToDelete, type ArchivedRun } from './retention';
import { endedManifest, readManifest, startManifest, type RunEnding, type RunManifest } from './runManifest';

/** What a run's `run.json` says when it starts, besides what [RunFolders] adds (S7 criterion 2). */
export type RunStart = Omit<RunManifest, 'format' | 'retention' | 'startedAt' | keyof RunEnding>;

/** The folder of one run: `runs/<id>/` under the storage folder. */
export interface RunFolder {
  readonly id: string;
  readonly path: string;
  /** The start time in milliseconds since the epoch. */
  readonly startedAt: number;
  /** The folder of process [index] of the run, `p<index>`; Testo creates it when it writes a report there. */
  processFolder(index: number): string;
}

const RECORD = 'run.json';

/** A run id: a UTC time stamp to the millisecond, maybe with `-NN` for runs of one millisecond and `-N` for an import. */
const RUN_ID = /^\d{8}T\d{9}Z(-\d+)*$/;

/**
 * The run folders under [storage]: one per run and its `run.json` (S5 criterion 5, S7 criteria 2, 3), and the cleanup
 * at the end of each run (S7 criterion 7). [now] is the clock; [remove] deletes a run folder.
 */
export class RunFolders {
  private readonly inProgress = new Set<string>();
  private lastId = '';

  constructor(
    private readonly storage: string,
    private readonly now: () => number = Date.now,
    private readonly remove: (folder: string) => void = (folder) => {
      rmSync(folder, { recursive: true, force: true });
    },
  ) {}

  /** Creates the folder and `run.json` of a new run. */
  start(fields: RunStart): RunFolder {
    const startedAt = this.now();
    const id = this.nextId(startedAt);
    const folder = this.folderOf(id);
    mkdirSync(folder, { recursive: true });
    writeAtomically(path.join(folder, RECORD), startManifest({ ...fields, startedAt }));
    this.inProgress.add(id);
    return { id, path: folder, startedAt, processFolder: (index) => path.join(folder, `p${String(index)}`) };
  }

  /**
   * Copies the reports of run [id] written outside its folder into it (S7 criterion 5), completes its `run.json` with
   * its [ending], then deletes the runs no longer kept, with [keep] the newest runs kept. Returns why a report could not
   * be copied or `run.json` could not be written, so a full disk or a removed storage folder does not keep the run from
   * ending.
   */
  end(id: string, ending: Omit<RunEnding, 'endedAt'>, keep: number): string | undefined {
    this.inProgress.delete(id);
    const copied = copyReports(this.folderOf(id), ending.reports);
    const file = path.join(this.folderOf(id), RECORD);
    const read = readManifestFile(file);
    let failure = copied.failure;
    if (read.kind === 'manifest') {
      try {
        writeAtomically(file, endedManifest(read.manifest, { ...ending, reports: copied.reports, endedAt: this.now() }));
      } catch (error) {
        const why = `Cannot write ${file}: ${reason(error)}`;
        failure = failure === undefined ? why : `${failure}\n${why}`;
      }
    }
    const failures = [failure, ...this.prune(keep)].filter((each) => each !== undefined);
    return failures.length === 0 ? undefined : failures.join('\n');
  }

  private folderOf(id: string): string {
    return path.join(this.storage, 'runs', id);
  }

  /** A UTC time stamp to the millisecond, with `-01`, `-02` … for runs started within the same one. */
  private nextId(startedAt: number): string {
    const stamp = new Date(startedAt).toISOString().replace(/[-:]/g, '').replace('.', '');
    let id = stamp;
    for (let n = 1; id <= this.lastId; n++) {
      id = `${stamp}-${String(n).padStart(2, '0')}`;
    }
    this.lastId = id;
    return id;
  }

  /** Deletes the runs no longer kept; returns why a folder could not be listed or deleted, going on with the others. */
  private prune(keep: number): string[] {
    const folder = path.join(this.storage, 'runs');
    let ids: string[];
    try {
      ids = readdirSync(folder, { withFileTypes: true })
        .filter((entry) => entry.isDirectory() && RUN_ID.test(entry.name))
        .map((entry) => entry.name);
    } catch (error) {
      return [`Cannot clean up the Testo runs in ${folder}: ${reason(error)}`];
    }
    const runs = ids.flatMap((id) => {
      const run = archivedRun(id, readManifestFile(path.join(this.folderOf(id), RECORD)));
      return run === undefined ? [] : [run];
    });
    return runsToDelete(runs, { keep, now: this.now(), inProgress: this.inProgress }).flatMap((id) => {
      try {
        this.remove(this.folderOf(id));
        return [];
      } catch (error) {
        return [`Cannot delete the Testo run folder ${this.folderOf(id)}: ${reason(error)}`];
      }
    });
  }
}

/** How a process run through testo.commandPrefix names its reports (S10 criterion 16). */
export interface ReportContainer {
  /** The process's staging folder as the container names it. */
  readonly stagingFolder: string;
  /** `<run folder>/p<N>` on the host, where its staged files are copied; undefined when the run has none. */
  readonly processFolder: string | undefined;
  readonly toHost: (file: string) => string;
}

/**
 * The places an announced report may be, in order: its [announced] path and [cwd]/`relativePath`; under a prefix
 * ([container]) first a path under the staging folder as the same relative path under the run folder, then the mapped
 * path (S10 criterion 16).
 */
export function reportCandidates(
  announced: { readonly path: string; readonly relativePath?: string },
  cwd: string,
  container?: ReportContainer,
): string[] {
  const relative = announced.relativePath === undefined ? [] : [path.join(cwd, announced.relativePath)];
  if (container === undefined) {
    return [announced.path, ...relative];
  }
  const staged = path.posix.relative(container.stagingFolder, announced.path);
  const copied =
    container.processFolder === undefined || staged === '' || staged.startsWith('..') || path.posix.isAbsolute(staged)
      ? []
      : [path.posix.join(normalizePath(container.processFolder), staged)];
  const mapped = container.toHost(announced.path);
  return [...copied, ...(mapped === announced.path ? [] : [mapped]), announced.path, ...relative];
}

/**
 * Where an announced report was written: the first of {@link reportCandidates} that exists and was modified at or after
 * [startedAt] floored to the whole second; undefined when none was (criterion 7). Under a prefix the time is not
 * checked, since the container's clock wrote the report (S10 criterion 16).
 */
export function writtenReportPath(
  announced: { readonly path: string; readonly relativePath?: string },
  cwd: string,
  startedAt: number,
  container?: ReportContainer,
): string | undefined {
  const since = container === undefined ? Math.floor(startedAt / 1000) * 1000 : -Infinity;
  return reportCandidates(announced, cwd, container).find((candidate) => {
    const at = modifiedAt(candidate);
    return at !== -Infinity && at >= since;
  });
}

function modifiedAt(file: string): number {
  try {
    return statSync(file).mtimeMs;
  } catch {
    return -Infinity;
  }
}

/** Writes [value] as JSON to [file] through a temporary file, so a reader never sees half of it. */
function writeAtomically(file: string, value: unknown): void {
  const temporary = `${file}.tmp`;
  try {
    writeFileSync(temporary, JSON.stringify(value));
    renameSync(temporary, file);
  } catch (error) {
    rmSync(temporary, { force: true });
    throw error;
  }
}

function reason(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function readManifestFile(file: string): ReturnType<typeof readManifest> {
  try {
    return readManifest(readFileSync(file, 'utf8'));
  } catch {
    return { kind: 'invalid' };
  }
}

/**
 * Run [id] as retention sees it: undefined for a newer format, which this extension leaves alone; an unreadable
 * `run.json` makes an incomplete run started at the time its id names.
 */
function archivedRun(id: string, read: ReturnType<typeof readManifest>): ArchivedRun | undefined {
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
