import * as path from 'node:path';
import type { ProcessLaunch, RunObserver } from '../vscode/runObserver';
import { normalizePath, testId, type TestLocation } from './locationHint';

/** One line of a run's `output.log`: an event of the run, [t] milliseconds after its start, [p] its process (S7 criterion 1). */
export type RecordedEvent =
  | { readonly e: 'runStarted'; readonly t: number; readonly folders: readonly string[] }
  | ({ readonly e: 'processStarted'; readonly t: number; readonly p: number; readonly folder: string } & Partial<ProcessLaunch>)
  | { readonly e: 'stdout'; readonly t: number; readonly p: number; readonly line: string }
  | { readonly e: 'stderr'; readonly t: number; readonly p: number; readonly line: string }
  | { readonly e: 'processFailed'; readonly t: number; readonly p: number; readonly message: string }
  | { readonly e: 'processExited'; readonly t: number; readonly p: number; readonly code: number | null }
  | { readonly e: 'notice'; readonly t: number; readonly folder: string; readonly text: string; readonly error: boolean }
  | { readonly e: 'runEnded'; readonly t: number; readonly stopped: boolean };

/** Spreads an event of type [E] without its kind and time, for the recorder. */
type Fields<E extends RecordedEvent['e']> = Omit<Extract<RecordedEvent, { e: E }>, 'e' | 't'>;

/**
 * Records the events of one run, started at [startedAt], as JSON lines given to [write]. The first error [write] throws
 * ends the recording and goes to [failed]; the run goes on (criteria 1, 6). Nothing is written after the run end.
 */
export class RunRecorder implements RunObserver {
  private stopped = false;

  constructor(
    private readonly startedAt: number,
    private readonly write: (line: string) => void,
    private readonly now: () => number,
    private readonly failed: (error: unknown) => void,
  ) {}

  runStarted(folders: readonly string[]): void {
    this.record('runStarted', { folders });
  }

  processStarted(process: number, folder: string, launch?: ProcessLaunch): void {
    this.record('processStarted', { p: process, folder, ...(launch === undefined ? {} : { command: launch.command, cwd: launch.cwd }) });
  }

  stdout(process: number, line: string): void {
    this.record('stdout', { p: process, line });
  }

  stderr(process: number, line: string): void {
    this.record('stderr', { p: process, line });
  }

  processFailed(process: number, message: string): void {
    this.record('processFailed', { p: process, message });
  }

  processExited(process: number, code: number | null): void {
    this.record('processExited', { p: process, code });
  }

  notice(folder: string, text: string, isError: boolean): void {
    this.record('notice', { folder, text, error: isError });
  }

  runEnded(stopped: boolean): void {
    this.record('runEnded', { stopped });
    this.stopped = true;
  }

  private record<E extends RecordedEvent['e']>(e: E, fields: Fields<E>): void {
    if (this.stopped) {
      return;
    }
    try {
      this.write(JSON.stringify({ e, t: this.now() - this.startedAt, ...fields }));
    } catch (error) {
      this.stopped = true;
      this.failed(error);
    }
  }
}

/** The events of an `output.log`, in order; a line that is not a recorded event is skipped (criterion 16). */
export function readEventLog(log: string): RecordedEvent[] {
  return log.split('\n').flatMap((line) => {
    const event = parseEvent(line);
    return event === undefined ? [] : [event];
  });
}

function parseEvent(line: string): RecordedEvent | undefined {
  let value: unknown;
  try {
    value = JSON.parse(line);
  } catch {
    return undefined;
  }
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return undefined;
  }
  const v = value as Record<string, unknown>;
  const { t, p } = v;
  if (typeof t !== 'number') {
    return undefined;
  }
  switch (v['e']) {
    case 'runStarted':
      return isStrings(v['folders']) ? { e: 'runStarted', t, folders: v['folders'] } : undefined;
    case 'processStarted': {
      const { folder, command, cwd } = v;
      if (typeof p !== 'number' || typeof folder !== 'string') {
        return undefined;
      }
      const launch = isStrings(command) && typeof cwd === 'string' ? { command, cwd } : {};
      return { e: 'processStarted', t, p, folder, ...launch };
    }
    case 'stdout':
    case 'stderr':
      return typeof p === 'number' && typeof v['line'] === 'string' ? { e: v['e'], t, p, line: v['line'] } : undefined;
    case 'processFailed':
      return typeof p === 'number' && typeof v['message'] === 'string' ? { e: 'processFailed', t, p, message: v['message'] } : undefined;
    case 'processExited': {
      const { code } = v;
      return typeof p === 'number' && (typeof code === 'number' || code === null) ? { e: 'processExited', t, p, code } : undefined;
    }
    case 'notice': {
      const { folder, text, error } = v;
      return typeof folder === 'string' && typeof text === 'string' && typeof error === 'boolean'
        ? { e: 'notice', t, folder, text, error }
        : undefined;
    }
    case 'runEnded':
      return typeof v['stopped'] === 'boolean' ? { e: 'runEnded', t, stopped: v['stopped'] } : undefined;
    default:
      return undefined;
  }
}

function isStrings(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((each) => typeof each === 'string');
}

/** The label of a run (criterion 2): «All tests» without [included] labels, else the first, with « and N more». */
export function runLabel(included: readonly string[] | undefined): string {
  const [first, ...more] = included ?? [];
  if (first === undefined) {
    return 'All tests';
  }
  return more.length === 0 ? first : `${first} and ${String(more.length)} more`;
}

/**
 * The key of a test in an archive (criterion 4): the name of its workspace folder, `/`, and its test id without data set
 * coordinates, its path relative to the folder at [folderPath]; equal on every machine that has the folder.
 */
export function locationKey(folderName: string, folderPath: string, location: TestLocation): string {
  const relative = path.posix.relative(normalizePath(folderPath), normalizePath(location.path));
  const test: TestLocation = { path: relative };
  const named = location.symbol === undefined ? test : { ...test, symbol: location.symbol };
  const member = location.member === undefined ? named : { ...named, member: location.member };
  return `${folderName}/${testId(location.kind === undefined ? member : { ...member, kind: location.kind })}`;
}

/** The most lines `tests.txt` holds (criterion 4). */
const MAX_TESTS_LINES = 50_000;

/** The text of `tests.txt`: each distinct location key once, in order, at most 50 000; undefined when there are none. */
export function testsFileText(keys: readonly string[]): string | undefined {
  const distinct = [...new Set(keys)].slice(0, MAX_TESTS_LINES);
  return distinct.length === 0 ? undefined : `${distinct.join('\n')}\n`;
}

/** The runs `testo.history.keep` keeps besides locked ones: [raw] when it is a whole number from 1, else 10 (criterion 27). */
export function historyKeep(raw: unknown): number {
  return typeof raw === 'number' && Number.isInteger(raw) && raw >= 1 ? raw : 10;
}
