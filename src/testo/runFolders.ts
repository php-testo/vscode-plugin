import { mkdirSync, rmSync, statSync } from 'node:fs';
import * as path from 'node:path';
import { normalizePath } from './locationHint';
import { copyReports } from './reportCopies';
import { keptReportRuns, runsToDelete, type ArchivedRun, type Retention } from './retention';
import { archivedRun, readManifestFile, reason, recordOf, runIdsIn, runStamp, writeAtomically } from './runFolderFiles';
import { importRun, type ImportResult } from './runZip';
import { endedManifest, startManifest, type RunEnding, type RunManifest } from './runManifest';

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

/** A complete run the history lists (criterion 11). */
export interface ListedRun {
  readonly id: string;
  readonly path: string;
  readonly manifest: RunManifest;
}

/** What «Clear History» deletes: the unlocked complete runs, or the locked ones too (criterion 9). */
export type ClearMode = 'unlocked' | 'all';

/** The modal question of «Clear History» (criterion 9, `B:116-117`). */
export const CLEAR_QUESTION =
  'Delete the archived Testo runs of this workspace, including the reports captured with them? The run the panel shows leaves the history but keeps its files until the next cleanup.';

/** The buttons of {@link CLEAR_QUESTION}, besides Cancel. */
export const CLEAR_CHOICES = ['Delete Unlocked', 'Delete All'] as const;

/** The mode the button [choice] of {@link CLEAR_QUESTION} picks; undefined for Cancel. */
export function clearMode(choice: string | undefined): ClearMode | undefined {
  return choice === 'Delete All' ? 'all' : choice === 'Delete Unlocked' ? 'unlocked' : undefined;
}

/**
 * The run folders under [storage]: one per run and its `run.json` (S5 criterion 5, S7 criteria 2, 3), and the cleanup
 * at the end of each run (S7 criterion 7). [now] is the clock; [remove] deletes a run folder; [busy] tells a run folder
 * whose mutation run may still be going, which counts as in progress (S9 criterion 27).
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
    private readonly busy: (folder: string) => boolean = () => false,
  ) {}

  /** Creates the folder and `run.json` of a new run. */
  start(fields: RunStart): RunFolder {
    const startedAt = this.now();
    const id = this.nextId(startedAt);
    const folder = this.folderOf(id);
    mkdirSync(folder, { recursive: true });
    writeAtomically(recordOf(folder), startManifest({ ...fields, startedAt }));
    this.inProgress.add(id);
    return { id, path: folder, startedAt, processFolder: (index) => path.join(folder, `p${String(index)}`) };
  }

  /**
   * Copies the reports of run [id] written outside its folder into it (S7 criterion 5), completes its `run.json` with
   * its [ending], then deletes the runs no longer kept, with [keep] the newest runs kept. Returns why a report could not
   * be copied or `run.json` could not be written, so a full disk or a removed storage folder does not keep the run from
   * ending. Run [id] and the run [shown] in the panel are left out of the cleanup, as `clear` spares its shown runs: a
   * `discard` one goes at a later run's end.
   */
  end(id: string, ending: Omit<RunEnding, 'endedAt'>, keep: number, shown?: string): string | undefined {
    this.inProgress.delete(id);
    const copied = copyReports(this.folderOf(id), ending.reports);
    const file = recordOf(this.folderOf(id));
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
    const failures = [failure, ...this.prune(keep, id, shown)].filter((each) => each !== undefined);
    return failures.length === 0 ? undefined : failures.join('\n');
  }

  /** Whether a run is in progress (S7 criterion 14). */
  get running(): boolean {
    return this.inProgress.size > 0;
  }

  /** The folder of run [id]. */
  pathOf(id: string): string {
    return this.folderOf(id);
  }

  /** The `run.json` of run [id], complete or not; undefined when it cannot be read. */
  manifestOf(id: string): RunManifest | undefined {
    const read = readManifestFile(recordOf(this.folderOf(id)));
    return read.kind === 'manifest' ? read.manifest : undefined;
  }

  /** The complete runs that are not `discard`, newest start first (criterion 11); none when `runs/` cannot be read. */
  list(): ListedRun[] {
    return this.readAll()
      .flatMap(({ id, read }) =>
        read.kind === 'manifest' && read.complete && read.manifest.retention !== 'discard' ? [{ id, path: this.folderOf(id), manifest: read.manifest }] : [],
      )
      .sort((a, b) => b.manifest.startedAt - a.manifest.startedAt);
  }

  /**
   * Sets the retention of run [id] in its `run.json` (criterion 8); a run in progress keeps it through its end, which
   * completes the same file. Returns why it could not be set.
   */
  setRetention(id: string, retention: Retention): string | undefined {
    const file = recordOf(this.folderOf(id));
    const read = readManifestFile(file);
    if (read.kind !== 'manifest') {
      return `Cannot read the Testo run ${id}.`;
    }
    try {
      writeAtomically(file, { ...read.manifest, retention });
      return undefined;
    } catch (error) {
      return `Cannot write ${file}: ${reason(error)}`;
    }
  }

  /** Imports the exported run [zip], locked (S7 criteria 21, 22). */
  importZip(zip: string): ImportResult {
    return importRun(this.storage, zip, this.now);
  }

  /**
   * «Clear History» (criterion 9): deletes the complete runs [mode] names, except that a run in progress or one in
   * [shown] becomes `discard`, and a workspace folder's kept coverage or mutation run (criterion 10) stays. Returns why
   * a run could not be deleted or marked, going on with the others.
   */
  clear(mode: ClearMode, shown: ReadonlySet<string>): string[] {
    const runs = this.readAll();
    const archived = runs.flatMap(({ id, read }) => archivedRun(id, read) ?? []);
    const kept = new Set(keptReportRuns([...archived].sort((a, b) => b.startedAt - a.startedAt)));
    return archived.flatMap((run): string[] => {
      // «Delete Unlocked» spares a locked run whatever else holds for it (`K:runs/TestoRunStore.kt` `clearHistory`).
      if (mode === 'unlocked' && run.retention === 'locked') {
        return [];
      }
      if (this.isInProgress(run.id) || (run.complete && shown.has(run.id) && !kept.has(run.id))) {
        return this.discard(run);
      }
      if (!run.complete || kept.has(run.id)) {
        return [];
      }
      return this.delete(run.id);
    });
  }

  /** Deletes the runs no longer kept, as at the end of a run; for after a mutation run ends (S9 criterion 27). */
  cleanUp(keep: number): string[] {
    return this.prune(keep);
  }

  private isInProgress(id: string): boolean {
    return this.inProgress.has(id) || this.busy(this.folderOf(id));
  }

  private discard(run: ArchivedRun): string[] {
    const failure = run.retention === 'discard' ? undefined : this.setRetention(run.id, 'discard');
    return failure === undefined ? [] : [failure];
  }

  private delete(id: string): string[] {
    try {
      this.remove(this.folderOf(id));
      return [];
    } catch (error) {
      return [`Cannot delete the Testo run folder ${this.folderOf(id)}: ${reason(error)}`];
    }
  }

  private folderOf(id: string): string {
    return path.join(this.storage, 'runs', id);
  }

  /** Each run folder with its read `run.json`; none when `runs/` cannot be read. */
  private readAll(): { readonly id: string; readonly read: ReturnType<typeof readManifestFile> }[] {
    let ids: string[];
    try {
      ids = runIdsIn(path.join(this.storage, 'runs'));
    } catch {
      return [];
    }
    return ids.map((id) => ({ id, read: readManifestFile(recordOf(this.folderOf(id))) }));
  }

  /** A UTC time stamp to the millisecond, with `-01`, `-02` … for runs started within the same one. */
  private nextId(startedAt: number): string {
    const stamp = runStamp(startedAt);
    let id = stamp;
    for (let n = 1; id <= this.lastId; n++) {
      id = `${stamp}-${String(n).padStart(2, '0')}`;
    }
    this.lastId = id;
    return id;
  }

  /**
   * Deletes the runs no longer kept, except the just [ended] one and the [shown] one; returns why a folder could not be
   * listed or deleted, going on with the others.
   */
  private prune(keep: number, ended?: string, shown?: string): string[] {
    const folder = path.join(this.storage, 'runs');
    let ids: string[];
    try {
      ids = runIdsIn(folder);
    } catch (error) {
      return [`Cannot clean up the Testo runs in ${folder}: ${reason(error)}`];
    }
    const runs = ids.flatMap((id) => archivedRun(id, readManifestFile(recordOf(this.folderOf(id)))) ?? []);
    const inProgress = new Set(runs.flatMap((run) => (this.isInProgress(run.id) ? [run.id] : [])));
    return runsToDelete(runs, { keep, now: this.now(), inProgress })
      .filter((id) => id !== ended && id !== shown)
      .flatMap((id) => this.delete(id));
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
