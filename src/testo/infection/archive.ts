import { createHash } from 'node:crypto';
import {
  closeSync,
  existsSync,
  mkdirSync,
  openSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
  writeSync,
} from 'node:fs';
import * as path from 'node:path';
import { applyTextLog, MutationRun } from './model';
import { MutationStream } from './stream';
import { parseTextLog } from './textLog';
import { writeAtomically } from '../runFolderFiles';
import { infoOf, readSummary, summaryOf, SUMMARY_FILE, type MutationRunInfo, type MutationSummary } from './archiveSummary';

export { readSummary, SUMMARY_FILE, type FileScore, type MutationRunInfo, type MutationSummary } from './archiveSummary';

/** The folder of a process's mutation runs: `<run folder>/p<N>/infection`. */
export const ARCHIVE_DIR = 'infection';
/** Every line Infection printed, the command line first. */
export const STREAM_FILE = 'stream.log';
/** Infection's `--logger-text` report. */
export const TEXT_LOG = 'mutations.log';
/** A run's reruns of single mutants, `<run>/reruns/<ms>/`, replayed in order. */
export const RERUNS_DIR = 'reruns';
/** The mutation runs of one process kept; the oldest go once a new one is saved. */
export const KEEP = 5;
/** Marks a failed run or rerun that could not be deleted then: nothing reads it, and the next prune deletes it. */
export const DISCARDED_FILE = 'discarded';
/** How long a run without a finished summary, or with an unconfirmed stop, may still have a live process. */
export const INCOMPLETE_GRACE_MS = 24 * 3_600_000;

const RUN_DELETED = 'This Testo run is being deleted from the run history.';

/** A mutation run read back from its folder. */
export interface ArchivedMutationRun {
  readonly dir: string;
  readonly run: MutationRun;
  readonly info: MutationRunInfo;
}

/** A lease on a run folder's inputs, or why there is none. */
export type InputLease = { readonly release: () => void } | { readonly refused: string };

export function newRunDir(root: string, startedAt: number): string {
  return path.join(root, String(startedAt));
}

/** The folder of a rerun; two reruns can start in one millisecond, so the name counts up to stay unique. */
export function newRerunDir(runDir: string, startedAt: number): string {
  let at = startedAt;
  while (existsSync(path.join(runDir, RERUNS_DIR, String(at)))) {
    at++;
  }
  return path.join(runDir, RERUNS_DIR, String(at));
}

/** The SHA-256 of [file] as hex; undefined when it cannot be read. */
export function fingerprintOf(file: string): string | undefined {
  try {
    return createHash('sha256').update(readFileSync(file)).digest('hex');
  } catch {
    return undefined;
  }
}

/** Writes `stream.log` of a run or a rerun line by line, making its folder. */
export class Recorder {
  private readonly fd: number;

  constructor(dir: string) {
    mkdirSync(dir, { recursive: true });
    this.fd = openSync(path.join(dir, STREAM_FILE), 'w');
  }

  line(line: string): void {
    writeSync(this.fd, `${line}\n`);
  }

  close(): void {
    closeSync(this.fd);
  }
}

/**
 * The mutation runs kept beside the Testo run they mutate (spec S9, criteria 9, 26, 27; `KI:TestoMutationArchive.kt`):
 * which ones there are, their summaries, pruning, and which inputs a live process still reads, so S7 does not delete a
 * Testo run under one. Node runs this on one thread, so the leases need no lock.
 */
export class MutationArchive {
  private readonly leases = new Map<string, number>();
  private readonly deleting = new Set<string>();
  private readonly now: () => number;

  constructor(options: { readonly now?: () => number } = {}) {
    this.now = options.now ?? Date.now;
  }

  /** Leases the inputs of [dir] while a process prepares or reads them; refused while its Testo run is being deleted. */
  protectInputs(dir: string): InputLease {
    const key = path.resolve(dir);
    if (this.isBeingDeleted(key)) {
      return { refused: RUN_DELETED };
    }
    this.leases.set(key, (this.leases.get(key) ?? 0) + 1);
    let released = false;
    return {
      release: () => {
        if (released) {
          return;
        }
        released = true;
        const left = (this.leases.get(key) ?? 1) - 1;
        if (left === 0) {
          this.leases.delete(key);
        } else {
          this.leases.set(key, left);
        }
      },
    };
  }

  /** {@link protectInputs} for [dir] of the Testo run [runFolder], refused when that run is already deleted. */
  protectRunInputs(runFolder: string, dir: string): InputLease {
    return isDirectory(runFolder) ? this.protectInputs(dir) : { refused: RUN_DELETED };
  }

  /** Whether a mutation run of [runFolder] may still be going, so S7 keeps the Testo run as in progress. */
  busy(runFolder: string): boolean {
    if (this.hasLeases(runFolder)) {
      return true;
    }
    try {
      return processRoots(runFolder).some((root) => subfolders(root).some((dir) => this.mustKeep(dir)));
    } catch {
      return true;
    }
  }

  /** Marks [runFolder] as being deleted when no mutation run of it may still be going; an unreadable archive keeps it. */
  claimForDeletion(runFolder: string): boolean {
    const key = path.resolve(runFolder);
    if (this.deleting.has(key) || this.busy(runFolder)) {
      return false;
    }
    this.deleting.add(key);
    return true;
  }

  deleteClaimed(runFolder: string): void {
    try {
      rmSync(runFolder, { recursive: true, force: true });
    } finally {
      this.deleting.delete(path.resolve(runFolder));
    }
  }

  deleteRunIfSafe(runFolder: string): boolean {
    if (!this.claimForDeletion(runFolder)) {
      return false;
    }
    this.deleteClaimed(runFolder);
    return true;
  }

  /** The mutation runs under [root], oldest first: folders with a summary that are not discarded. */
  runs(root: string): string[] {
    return subfolders(root)
      .filter((dir) => existsSync(path.join(dir, SUMMARY_FILE)) && !isDiscarded(dir))
      .sort((a, b) => startedAtOf(a) - startedAtOf(b));
  }

  /** Keeps the newest [keep] runs under [root]; a folder that is no run takes no place and goes once nothing needs it. */
  prune(root: string, keep: number = KEEP): void {
    const kept = new Set(keep <= 0 ? [] : this.runs(root).slice(-keep));
    for (const dir of subfolders(root)) {
      if (!kept.has(dir) && !this.mustKeep(dir)) {
        deleteOrMark(dir);
      }
    }
  }

  /** Deletes [dir], a failed run or rerun; one still leased, or that cannot be deleted now, is marked instead. */
  discard(dir: string): void {
    if (this.isBeingDeleted(path.resolve(dir)) || !isDirectory(dir)) {
      return;
    }
    if (this.hasLeases(dir)) {
      mark(dir);
    } else {
      deleteOrMark(dir);
    }
  }

  /** The run under [root] whose stop went unconfirmed within the grace period, with why (criterion 9). */
  unconfirmedRun(root: string): { readonly dir: string; readonly reason: string } | undefined {
    for (const dir of this.runs(root)) {
      const summary = readSummary(dir);
      if (summary?.unconfirmedReason !== undefined && this.unconfirmedWithinGrace(summary)) {
        return { dir, reason: summary.unconfirmedReason };
      }
    }
    return undefined;
  }

  /**
   * Writes the summary of [run] into [dir] by an atomic rename; files in [rescored] were judged again just now, the
   * rest keep when they last were. Writes nothing into a folder gone or being deleted.
   */
  writeSummary(dir: string, run: MutationRun, info: MutationRunInfo, rescored: ReadonlySet<string> = new Set()): void {
    if (this.isBeingDeleted(path.resolve(dir)) || !isDirectory(dir)) {
      return;
    }
    const previous = readSummary(dir)?.scores ?? {};
    const summary = summaryOf(run, info, this.now(), (file) =>
      rescored.has(file) ? this.now() : (previous[file]?.at ?? info.startedAt),
    );
    writeAtomically(path.join(dir, SUMMARY_FILE), summary);
  }

  /** The run kept in [dir]: its stream and text log replayed, then each rerun's in order; undefined without a summary. */
  load(dir: string): ArchivedMutationRun | undefined {
    const summary = readSummary(dir);
    if (summary === undefined) {
      return undefined;
    }
    const run = new MutationRun();
    replay(dir, run, false);
    for (const rerun of subfolders(path.join(dir, RERUNS_DIR))
      .filter((each) => !isDiscarded(each))
      .sort((a, b) => startedAtOf(a) - startedAtOf(b))) {
      replay(rerun, run, true);
    }
    return { dir, run, info: infoOf(summary) };
  }

  private mustKeep(dir: string): boolean {
    if (this.hasLeases(dir)) {
      return true;
    }
    if (isDiscarded(dir)) {
      return false;
    }
    const summary = readSummary(dir);
    if (summary === undefined || summary.finishedAt <= 0) {
      // No finished summary: a process the editor died under may still read the inputs, for hours, not for days.
      return this.now() - startedAtOf(dir) <= INCOMPLETE_GRACE_MS;
    }
    return summary.unconfirmedReason !== undefined && this.unconfirmedWithinGrace(summary);
  }

  /** A summary written before `unconfirmedAt` existed is timed from when the run finished. */
  private unconfirmedWithinGrace(summary: MutationSummary): boolean {
    const at = summary.unconfirmedAt > 0 ? summary.unconfirmedAt : summary.finishedAt;
    return this.now() - at <= INCOMPLETE_GRACE_MS;
  }

  private hasLeases(dir: string): boolean {
    const key = path.resolve(dir);
    return [...this.leases.keys()].some((leased) => isWithin(leased, key));
  }

  private isBeingDeleted(key: string): boolean {
    return [...this.deleting].some((deleting) => isWithin(key, deleting));
  }
}

function replay(dir: string, run: MutationRun, rerun: boolean): void {
  const stream = new MutationStream(run, { rerun });
  try {
    stream.feed(readFileSync(path.join(dir, STREAM_FILE), 'utf8'), 'stdout');
  } catch {
    // A run that never wrote its stream has no mutants to replay.
  }
  stream.flush();
  try {
    applyTextLog(run, parseTextLog(readFileSync(path.join(dir, TEXT_LOG), 'utf8')));
  } catch {
    // Without a text log the mutants keep the stream's own snippets.
  }
}

/** The `p<N>/infection` folders of a Testo run folder. */
export function processRoots(runFolder: string): string[] {
  if (!existsSync(runFolder)) {
    return [];
  }
  return readdirSync(runFolder, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && /^p\d+$/.test(entry.name))
    .map((entry) => path.join(runFolder, entry.name, ARCHIVE_DIR));
}

function subfolders(root: string): string[] {
  if (!existsSync(root)) {
    return [];
  }
  return readdirSync(root, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => path.join(root, entry.name));
}

/** The start in the folder's name, `<ms>`; else when it was last changed. */
function startedAtOf(dir: string): number {
  const name = path.basename(dir).split('-')[0] ?? '';
  if (/^\d+$/.test(name)) {
    return Number(name);
  }
  try {
    return statSync(dir).mtimeMs;
  } catch {
    return 0;
  }
}

function isDiscarded(dir: string): boolean {
  return existsSync(path.join(dir, DISCARDED_FILE));
}

/** A deletion that stops at a locked file may already have taken the marker, so mark it again. */
function deleteOrMark(dir: string): void {
  try {
    rmSync(dir, { recursive: true, force: true });
  } catch {
    if (isDirectory(dir)) {
      mark(dir);
    }
  }
}

function mark(dir: string): void {
  try {
    writeFileSync(path.join(dir, DISCARDED_FILE), '');
  } catch {
    // The next prune tries the folder again.
  }
}

function isDirectory(dir: string): boolean {
  try {
    return statSync(dir).isDirectory();
  } catch {
    return false;
  }
}

/** Whether [child] is [parent] or inside it; both resolved. */
function isWithin(child: string, parent: string): boolean {
  const relative = path.relative(parent, child);
  return relative === '' || (!relative.startsWith('..') && !path.isAbsolute(relative));
}
