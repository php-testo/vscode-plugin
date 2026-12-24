import { readFileSync } from 'node:fs';
import * as path from 'node:path';
import { RunReports } from './reports';
import { readManifestFile, recordOf } from './runFolderFiles';
import type { RunManifest, WrittenReport } from './runManifest';
import { readEventLog, type RecordedEvent } from './runArchive';
import type { RunObserver } from './runObserver';
import { normalizePath } from './locationHint';

/** A clock that tells a set time while a replay runs and the real time otherwise (S7 criterion 13). */
export class ReplayClock {
  private at: number | undefined;

  constructor(private readonly real: () => number = Date.now) {}

  /** Pass this to the panel model as its clock. */
  readonly now = (): number => this.at ?? this.real();

  set(time: number | undefined): void {
    this.at = time;
  }
}

/**
 * Feeds the events of [log], a run's `output.log`, in order to [target], with [clock] set to each event's recorded
 * time after [startedAt]. A line that cannot be parsed is skipped; a log with no run end ends as stopped at the time
 * of its last event (criterion 16). The clock tells the real time again afterwards.
 */
export function replayLog(log: string, startedAt: number, target: RunObserver, clock: ReplayClock): void {
  const events = readEventLog(log);
  try {
    for (const event of events) {
      clock.set(startedAt + event.t);
      dispatch(event, target);
    }
    if (!events.some((event) => event.e === 'runEnded')) {
      target.runEnded(true);
    }
  } finally {
    clock.set(undefined);
  }
}

function dispatch(event: RecordedEvent, target: RunObserver): void {
  switch (event.e) {
    case 'runStarted':
      target.runStarted(event.folders);
      return;
    case 'processStarted':
      target.processStarted(event.p, event.folder, event.command === undefined || event.cwd === undefined ? undefined : { command: event.command, cwd: event.cwd });
      return;
    case 'stdout':
      target.stdout(event.p, event.line);
      return;
    case 'stderr':
      target.stderr(event.p, event.line);
      return;
    case 'processFailed':
      target.processFailed(event.p, event.message);
      return;
    case 'processExited':
      target.processExited(event.p, event.code);
      return;
    case 'notice':
      target.notice(event.folder, event.text, event.error);
      return;
    case 'runEnded':
      target.runEnded(event.stopped);
      return;
  }
}

/**
 * The report buttons of a replayed run (criterion 15): one ready button per HTML report `run.json` lists, at its copy
 * in the run folder [runFolder] when it has one; never the time rule of S5 criterion 7, and nothing opens on its own.
 */
export function replayReports(reports: readonly WrittenReport[], runFolder: string): RunReports {
  const decisions = new RunReports({ autoOpen: 'never', notify: false });
  const located = reports.map((report) => {
    const copy = report.copy === undefined ? undefined : path.join(runFolder, report.copy);
    // A run replayed from its own folder keeps the recorded path, the one its live buttons showed.
    return copy === undefined || normalizePath(copy) === normalizePath(report.path) ? report : { ...report, path: copy };
  });
  for (const report of located) {
    decisions.announce(report);
  }
  decisions.end(true, located);
  return decisions;
}

/** Shown instead of a replay while a run is in progress (criterion 14). */
export const REPLAY_BUSY = 'Wait for the current Testo run to end before loading a replay.';

/** Shown instead of a replay of a run of a newer `run.json` format (criterion 16). */
export const REPLAY_NEWER = 'This Testo run was recorded by a newer extension.';

/** What a run folder holds for a replay: its complete `run.json` and `output.log`, a newer format, or no run. */
export type LoadedReplay =
  | { readonly kind: 'replay'; readonly manifest: RunManifest; readonly log: string }
  | { readonly kind: 'newer' }
  | { readonly kind: 'invalid' };

/** Reads the run folder [folder] for a replay; a missing `output.log` replays as an empty run. */
export function loadReplay(folder: string): LoadedReplay {
  const read = readManifestFile(recordOf(folder));
  if (read.kind !== 'manifest' || !read.complete) {
    return read.kind === 'newer' ? read : { kind: 'invalid' };
  }
  let log = '';
  try {
    log = readFileSync(path.join(folder, 'output.log'), 'utf8');
  } catch {
    // A run whose recording failed before its first event has no log; it replays as ended with nothing in it.
  }
  return { kind: 'replay', manifest: read.manifest, log };
}
