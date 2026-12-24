import { createHash } from 'node:crypto';
import { closeSync, existsSync, mkdirSync, openSync, readFileSync, writeSync } from 'node:fs';
import * as path from 'node:path';
import { applyTextLog, type MutationRun } from './model';
import { MutationStream } from './stream';
import { parseTextLog } from './textLog';

/** Every line Infection printed, the command line first. */
export const STREAM_FILE = 'stream.log';
/** Infection's `--logger-text` report. */
export const TEXT_LOG = 'mutations.log';
/** A run's reruns of single mutants, `<run>/reruns/<ms>/`, replayed in order. */
export const RERUNS_DIR = 'reruns';

/** The folder of a run started at [startedAt] under a process's [root]. */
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

/** Fills [run] from the stream and text log kept in [dir]; [rerun]: the folder is a rerun's. */
export function replay(dir: string, run: MutationRun, rerun: boolean): void {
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
