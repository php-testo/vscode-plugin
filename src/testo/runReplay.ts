import * as path from 'node:path';
import { RunReports } from './reports';
import type { WrittenReport } from './runManifest';
import { readEventLog, type RecordedEvent } from './runArchive';
import type { RunObserver } from './runObserver';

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
  const located = reports.map((report) => (report.copy === undefined ? report : { ...report, path: path.join(runFolder, report.copy) }));
  for (const report of located) {
    decisions.announce(report);
  }
  decisions.end(true, located);
  return decisions;
}
