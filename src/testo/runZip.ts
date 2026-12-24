import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import * as path from 'node:path';
import { unzipSync, zipSync, type Unzipped } from 'fflate';
import type { RunManifest } from './runManifest';
import { readManifestFile, reason, recordOf, runStamp, writeAtomically } from './runFolderFiles';

/** Shown when an imported zip holds no complete run (S7 criterion 22, `B:136`). */
export const NO_RUN = 'That archive holds no Testo run.';

export const exportedMessage = (file: string): string => `Testo run exported to ${file}`;
export const exportFailedMessage = (why: string): string => `Could not export the Testo run: ${why}.`;

export type ExportResult = { readonly kind: 'exported' } | { readonly kind: 'failed'; readonly reason: string };

/** An import: the run moved into `runs/<id>`, a zip of no complete run, or a run of a newer `run.json` format. */
export type ImportResult =
  | { readonly kind: 'imported'; readonly id: string; readonly path: string }
  | { readonly kind: 'none' }
  | { readonly kind: 'newer' };

/**
 * The name an export is offered under (criterion 20): [label] with each run of characters outside `[A-Za-z0-9._-]` made
 * `-` and trimmed of `-`, `testo-run` when nothing is left, then `-<start time in epoch ms>.zip`.
 */
export function exportFileName(label: string, startedAt: number): string {
  const name = label.replace(/[^A-Za-z0-9._-]+/g, '-').replace(/^-+|-+$/g, '') || 'testo-run';
  return `${name}-${String(startedAt)}.zip`;
}

/** Zips every file of the run folder [folder] into [target] (criterion 20). */
export function exportRun(folder: string, target: string): ExportResult {
  try {
    const entries: Record<string, Uint8Array> = {};
    for (const file of filesIn(folder)) {
      entries[path.relative(folder, file).split(path.sep).join('/')] = readFileSync(file);
    }
    mkdirSync(path.dirname(target), { recursive: true });
    writeFileSync(target, zipSync(entries));
    return { kind: 'exported' };
  } catch (error) {
    return { kind: 'failed', reason: reason(error) };
  }
}

/** How much one import may unpack: a larger zip is refused before it fills the extension host's memory. */
export interface ImportLimits {
  /** The sum of the entries' unpacked sizes. */
  readonly bytes: number;
  readonly entries: number;
}

export const IMPORT_LIMITS: ImportLimits = { bytes: 1024 * 1024 * 1024, entries: 100_000 };

/** A staging folder this old was left by an import that did not finish; younger ones may be another window's. */
const STALE_STAGING_MS = 3_600_000;

/**
 * Imports the exported run [zip] into `<storage>/runs/` (criteria 21, 22): unpacks it into a staging folder outside
 * `runs/`, skipping entries that would land outside it, checks its `run.json`, locks it there, then moves it to the id
 * of its start time, `-2`, `-3` on a clash. Nothing is left behind when it is no run or exceeds [limits]. [now] names
 * the staging folder.
 */
export function importRun(storage: string, zip: string, now: () => number = Date.now, limits: ImportLimits = IMPORT_LIMITS): ImportResult {
  const started = now();
  const staging = path.join(storage, `import-${String(started)}`);
  try {
    removeStaleStaging(storage, started);
    unpack(unzipWithin(readFileSync(zip), limits), staging);
    const read = readManifestFile(recordOf(staging));
    if (read.kind !== 'manifest' || !read.complete) {
      rmSync(staging, { recursive: true, force: true });
      return read.kind === 'newer' ? read : { kind: 'none' };
    }
    const runs = path.join(storage, 'runs');
    mkdirSync(runs, { recursive: true });
    const id = freeId(runs, runStamp(read.manifest.startedAt));
    const target = path.join(runs, id);
    writeAtomically(recordOf(staging), { ...read.manifest, ...reportsWithin(read.manifest.reports, target), retention: 'locked' });
    renameSync(staging, target);
    return { kind: 'imported', id, path: target };
  } catch {
    rmSync(staging, { recursive: true, force: true });
    return { kind: 'none' };
  }
}

/** Unzips [data], throwing once the entries' declared sizes or their count pass [limits]; fflate never inflates past the declared size. */
function unzipWithin(data: Uint8Array, limits: ImportLimits): Unzipped {
  let bytes = 0;
  let entries = 0;
  return unzipSync(data, {
    filter: (file) => {
      bytes += file.originalSize;
      entries += 1;
      if (bytes > limits.bytes || entries > limits.entries) {
        throw new Error('the archive is larger than an import may unpack');
      }
      return true;
    },
  });
}

function removeStaleStaging(storage: string, now: number): void {
  for (const name of existsSync(storage) ? readdirSync(storage) : []) {
    const stamp = /^import-(\d+)$/.exec(name)?.[1];
    if (stamp !== undefined && now - Number(stamp) >= STALE_STAGING_MS) {
      rmSync(path.join(storage, name), { recursive: true, force: true });
    }
  }
}

/**
 * The [reports] whose `copy` lies in [folder], each with its path there; the others are dropped, so an imported run's
 * buttons open nothing outside its folder, whatever path a crafted `run.json` names.
 */
function reportsWithin(reports: RunManifest['reports'], folder: string): Pick<RunManifest, 'reports'> {
  if (reports === undefined) {
    return {};
  }
  return {
    reports: reports.flatMap((report) => {
      const copy = report.copy === undefined ? undefined : path.resolve(folder, report.copy);
      return copy === undefined || !isWithin(folder, copy) ? [] : [{ ...report, path: copy }];
    }),
  };
}

function isWithin(root: string, file: string): boolean {
  const relative = path.relative(root, file);
  return relative !== '' && !relative.startsWith('..') && !path.isAbsolute(relative);
}

/** Writes [entries] under [root]; an entry that would land outside it is skipped (`KT:TestoRunArchiveTest.kt:46`). */
function unpack(entries: Readonly<Record<string, Uint8Array>>, root: string): void {
  mkdirSync(root, { recursive: true });
  for (const [name, bytes] of Object.entries(entries)) {
    const file = path.resolve(root, name);
    if (!isWithin(root, file)) {
      continue;
    }
    if (name.endsWith('/')) {
      mkdirSync(file, { recursive: true });
      continue;
    }
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, bytes);
  }
}

function freeId(runs: string, stamp: string): string {
  let id = stamp;
  for (let n = 2; existsSync(path.join(runs, id)); n++) {
    id = `${stamp}-${String(n)}`;
  }
  return id;
}

function filesIn(folder: string): string[] {
  return readdirSync(folder, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(folder, entry.name);
    return entry.isDirectory() ? filesIn(full) : [full];
  });
}
