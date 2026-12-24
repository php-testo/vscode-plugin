import { closeSync, openSync, writeFileSync, writeSync } from 'node:fs';
import * as path from 'node:path';
import { RunModel } from '../panel/model/runModel';
import type { ProcessLaunch, RunObserver } from './runObserver';
import { RunRecorder, testsFileText } from './runArchive';
import type { ManifestProcess, RunEnding } from './runManifest';

/** What one run's recording needs: its folder, its start, the clock, and where its single write error goes. */
export interface RecordingOptions {
  /** The run folder; `output.log` and `tests.txt` go there. */
  readonly folder: string;
  readonly startedAt: number;
  readonly now: () => number;
  /** The name of the workspace folder at a folder path, as `run.json` and the location keys use it. */
  readonly folderName: (folderPath: string) => string;
  /** The first write error of the run, as one line for the Testo output channel (criterion 6). */
  readonly failed: (message: string) => void;
  /** How `output.log` is opened, appended to and closed; tests pass their own. */
  readonly logFile?: LogFile;
}

/** The file operations of `output.log`: open once for appending, write each line, close at the end. */
export interface LogFile {
  open(file: string): number;
  write(descriptor: number, text: string): void;
  close(descriptor: number): void;
}

const NODE_LOG_FILE: LogFile = {
  open: (file) => openSync(file, 'a'),
  write: (descriptor, text) => {
    writeSync(descriptor, text);
  },
  close: (descriptor) => {
    closeSync(descriptor);
  },
};

/** What `run.json` gains at the end of a run from its events (criterion 3). */
export type RunSummary = Pick<RunEnding, 'processes' | 'counts' | 'verdict'>;

/**
 * The archive of one run, fed the events of that run only (criteria 1, 3, 4, 6): it appends them to `output.log` and
 * keeps what the run's end writes into `run.json`. A run model of its own gives the counts and S4's verdict, so they do
 * not depend on what the panel shows.
 */
export class RunRecording implements RunObserver {
  private readonly recorder: RunRecorder;
  private readonly model: RunModel;
  private readonly processes = new Map<number, ManifestProcess>();
  private broken = false;
  private readonly logFile: LogFile;
  /** `output.log`, open from the first event until the run end or the first write error. */
  private descriptor: number | undefined;

  constructor(private readonly options: RecordingOptions) {
    const log = path.join(options.folder, 'output.log');
    this.logFile = options.logFile ?? NODE_LOG_FILE;
    this.recorder = new RunRecorder(
      options.startedAt,
      (line) => {
        this.descriptor ??= this.logFile.open(log);
        this.logFile.write(this.descriptor, `${line}\n`);
      },
      options.now,
      (error) => {
        this.closeLog();
        this.fail(log, error);
      },
    );
    this.model = new RunModel(options.now, { keepOutput: false });
  }

  runStarted(folders: readonly string[]): void {
    this.recorder.runStarted(folders);
    this.model.runStarted(folders);
  }

  processStarted(process: number, folder: string, launch?: ProcessLaunch): void {
    this.recorder.processStarted(process, folder, launch);
    this.model.processStarted(process, folder);
    this.processes.set(process, {
      folder: this.options.folderName(folder),
      cwd: launch?.cwd ?? folder,
      command: launch?.command ?? [],
      exitCode: null,
      ...(launch?.container === undefined ? {} : { container: launch.container }),
    });
  }

  stdout(process: number, line: string): void {
    this.recorder.stdout(process, line);
    this.model.stdout(process, line);
  }

  stderr(process: number, line: string): void {
    this.recorder.stderr(process, line);
    this.model.stderr(process, line);
  }

  processFailed(process: number, message: string): void {
    this.recorder.processFailed(process, message);
    this.model.processFailed(process, message);
  }

  processExited(process: number, code: number | null): void {
    this.recorder.processExited(process, code);
    this.model.processExited(process, code);
    const started = this.processes.get(process);
    if (started !== undefined) {
      this.processes.set(process, { ...started, exitCode: code });
    }
  }

  notice(folder: string, text: string, isError: boolean): void {
    this.recorder.notice(folder, text, isError);
    this.model.notice(folder, text, isError);
  }

  runEnded(stopped: boolean): void {
    this.recorder.runEnded(stopped);
    this.model.runEnded(stopped);
    this.closeLog();
  }

  private closeLog(): void {
    const descriptor = this.descriptor;
    this.descriptor = undefined;
    if (descriptor !== undefined) {
      try {
        this.logFile.close(descriptor);
      } catch {
        // Every line was written already; a failed close loses nothing.
      }
    }
  }

  /** The processes in start order, the number of tests of each status, and the verdict once the run ended. */
  summary(): RunSummary {
    const state = this.model.state();
    const counts = Object.fromEntries(state.counters.map((counter) => [counter.status, counter.count]));
    const processes = [...this.processes.entries()].sort(([a], [b]) => a - b).map(([, process]) => process);
    return state.verdict === undefined ? { processes, counts } : { processes, counts, verdict: state.verdict };
  }

  /** Writes `tests.txt` from the location [keys] of the tests that started; none when there are none (criterion 4). */
  writeTests(keys: readonly string[]): void {
    const text = testsFileText(keys);
    if (text === undefined || this.broken) {
      return;
    }
    const file = path.join(this.options.folder, 'tests.txt');
    try {
      writeFileSync(file, text);
    } catch (error) {
      this.fail(file, error);
    }
  }

  private fail(file: string, error: unknown): void {
    if (this.broken) {
      return;
    }
    this.broken = true;
    this.options.failed(`Cannot record the Testo run in ${file}: ${error instanceof Error ? error.message : String(error)}`);
  }
}
