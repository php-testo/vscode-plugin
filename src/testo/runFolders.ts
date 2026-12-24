import { mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import * as path from 'node:path';

/** The test profile a run was started with. */
export type ProfileKind = 'run' | 'debug' | 'coverage';

/** A report a run wrote, as `run.json` keeps it: [folder] is the workspace folder of the process that wrote it. */
export interface WrittenReport {
  readonly format: string;
  readonly path: string;
  readonly name: string;
  readonly folder: string;
}

/** What `run.json` holds: the profile, the workspace folders, and the written reports once the run ended. */
export interface RunRecord {
  readonly profile: ProfileKind;
  readonly folders: readonly string[];
  readonly reports?: readonly WrittenReport[];
}

/** The folder of one run: `runs/<id>/` under the storage folder. */
export interface RunFolder {
  readonly id: string;
  readonly path: string;
  /** The start time in milliseconds since the epoch. */
  readonly startedAt: number;
  /** The folder of process [index] of the run, `p<index>`; Testo creates it when it writes a report there. */
  processFolder(index: number): string;
}

/** The run folders kept besides the runs in progress, counting the new one (criterion 5). */
const KEPT_RUNS = 5;
const RECORD = 'run.json';

/**
 * The run folders under [storage]: one per run, its `run.json`, and the pruning of old ones when a run starts
 * (S5 criterion 5). [now] is the clock.
 */
export class RunFolders {
  private readonly inProgress = new Set<string>();
  private lastId = '';

  constructor(
    private readonly storage: string,
    private readonly now: () => number = Date.now,
  ) {}

  /** Creates the folder and `run.json` of a new run, then deletes the run folders no longer kept. */
  start(record: Omit<RunRecord, 'reports'>): RunFolder {
    const startedAt = this.now();
    const id = this.nextId(startedAt);
    const folder = this.folderOf(id);
    mkdirSync(folder, { recursive: true });
    writeFileSync(path.join(folder, RECORD), JSON.stringify(record));
    this.inProgress.add(id);
    this.prune();
    return { id, path: folder, startedAt, processFolder: (index) => path.join(folder, `p${String(index)}`) };
  }

  /**
   * Records the written [reports] of run [id] in its `run.json`; the run no longer counts as in progress. Returns why
   * `run.json` could not be written, so a full disk or a removed storage folder does not keep the run from ending.
   */
  end(id: string, reports: readonly WrittenReport[]): string | undefined {
    this.inProgress.delete(id);
    const file = path.join(this.folderOf(id), RECORD);
    const record = readRecord(file);
    if (record === undefined) {
      return undefined;
    }
    try {
      writeFileSync(file, JSON.stringify({ ...record, reports }));
      return undefined;
    } catch (error) {
      return `Cannot write ${file}: ${error instanceof Error ? error.message : String(error)}`;
    }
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

  private prune(): void {
    const ids = readdirSync(path.join(this.storage, 'runs')).sort().reverse();
    const records = new Map(ids.map((id) => [id, readRecord(path.join(this.folderOf(id), RECORD))]));
    const kept = new Set([...this.inProgress, ...ids.slice(0, KEPT_RUNS), ...latestCoverageRuns(ids, records)]);
    for (const id of ids) {
      if (!kept.has(id)) {
        rmSync(this.folderOf(id), { recursive: true, force: true });
      }
    }
  }
}

/**
 * Where an announced report was written: the first of its [announced] path and [cwd]/`relativePath` that exists and was
 * modified at or after [startedAt] floored to the whole second; undefined when neither was (criterion 7).
 */
export function writtenReportPath(
  announced: { readonly path: string; readonly relativePath?: string },
  cwd: string,
  startedAt: number,
): string | undefined {
  const since = Math.floor(startedAt / 1000) * 1000;
  const candidates = [announced.path, ...(announced.relativePath === undefined ? [] : [path.join(cwd, announced.relativePath)])];
  return candidates.find((candidate) => modifiedAt(candidate) >= since);
}

function modifiedAt(file: string): number {
  try {
    return statSync(file).mtimeMs;
  } catch {
    return -Infinity;
  }
}

/** For each workspace folder, the latest coverage run among [ids] (newest first) that lists a report of it (S6). */
function latestCoverageRuns(ids: readonly string[], records: ReadonlyMap<string, RunRecord | undefined>): string[] {
  const latest = new Map<string, string>();
  for (const id of ids) {
    const record = records.get(id);
    if (record?.profile !== 'coverage') {
      continue;
    }
    for (const report of record.reports ?? []) {
      if (!latest.has(report.folder)) {
        latest.set(report.folder, id);
      }
    }
  }
  return [...latest.values()];
}

/** The `run.json` at [file], or undefined when it is missing or not of that shape. */
function readRecord(file: string): RunRecord | undefined {
  let parsed: unknown;
  try {
    parsed = JSON.parse(readFileSync(file, 'utf8'));
  } catch {
    return undefined;
  }
  if (!isRecord(parsed) || !isProfile(parsed['profile']) || !isStringArray(parsed['folders'])) {
    return undefined;
  }
  const reports = parsed['reports'];
  const base = { profile: parsed['profile'], folders: parsed['folders'] };
  return Array.isArray(reports) ? { ...base, reports: reports.filter(isWrittenReport) } : base;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isProfile(value: unknown): value is ProfileKind {
  return value === 'run' || value === 'debug' || value === 'coverage';
}

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((each) => typeof each === 'string');
}

function isWrittenReport(value: unknown): value is WrittenReport {
  return isRecord(value) && ['format', 'path', 'name', 'folder'].every((key) => typeof value[key] === 'string');
}
