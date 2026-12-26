import { readFileSync } from 'node:fs';
import * as path from 'node:path';
import type { ProcessCommand } from '../containerCommand';
import {
  ARCHIVE_DIR,
  fingerprintOf,
  newRunDir,
  Recorder,
  TEXT_LOG,
  type MutationArchive,
  type MutationRunInfo,
} from './archive';
import { infectionArguments } from './arguments';
import type { MutationStaging, StopMutationInContainer } from './container';
import { assembleCoverage, coveredSourceFiles, type ProcessReports } from './coverageCopy';
import { applyTextLog, endedBeforeFirstMutant, MutationRun } from './model';
import { startInfection, unconfirmedText, type KillTree, type SpawnTool, type ToolOutcome } from './process';
import type { InfectionSettings } from './settings';
import { MutationStream } from './stream';
import { parseTextLog } from './textLog';

/** The HTML report Infection writes into the run's folder. */
export const HTML_REPORT = 'report.html';
/** The copy of the reports Infection reads, deleted once it has exited (criterion 6). */
export const COVERAGE_COPY = 'coverage';

/** One mutation run of process [processIndex] of a complete Testo run that passed criterion 3. */
export interface MutationLaunchSpec {
  readonly archive: MutationArchive;
  /** The Testo run folder, `runs/<id>`. */
  readonly runFolder: string;
  readonly processIndex: number;
  readonly title: string;
  readonly reports: ProcessReports;
  /**
   * The process to run for Infection's arguments: `<testo.php> <infection> <args>`, under a prefix when one is set;
   * [startedAt] names the mutation run.
   */
  readonly command: (args: readonly string[], startedAt: number) => ProcessCommand;
  /** The process's working directory. */
  readonly cwd: string;
  readonly environment?: Readonly<Record<string, string | undefined>>;
  readonly settings?: InfectionSettings;
  /** A file or folder the run is narrowed to (criterion 7). */
  readonly filter?: string;
  /** A host path as the interpreter names it; the path itself unless a container maps it. */
  readonly toInterpreter?: (hostPath: string) => string;
  /** A mutated file's host path from the interpreter's path; the path itself unless a container maps it. */
  readonly toHost?: (interpreterPath: string) => string | undefined;
  /** Under a command prefix: where Infection writes when the container cannot reach the run folder (spec S10, criterion 21). */
  readonly staging?: MutationStaging;
  /** Under a command prefix: kills Infection in the container on a stop (spec S10, criterion 13). */
  readonly stop?: StopMutationInContainer;
  /** Called while the stream changes the run, for progress. */
  readonly onChange?: () => void;
  readonly now?: () => number;
  readonly spawn?: SpawnTool;
  readonly killTree?: KillTree;
  readonly stopTimeoutMs?: number;
}

/**
 * What becomes of a finished run's folder (`KI:TestoMutationModel.kt:375-385`). The plugin's KEEP_UNCONFIRMED has no
 * counterpart: only a stop leaves a process unconfirmed, and a stopped run is kept.
 */
export type MutationRunFate = 'keep' | 'discard';

/** A failed run (criterion 12) is discarded; a stopped one is kept. */
export function mutationRunFate(state: { readonly stopped: boolean; readonly exitCode: number | null; readonly mutants: number }): MutationRunFate {
  return state.stopped || !endedBeforeFirstMutant(state.exitCode, state.mutants) ? 'keep' : 'discard';
}

/** A mutation run that ended. */
export interface MutationRunResult {
  readonly run: MutationRun;
  readonly info: MutationRunInfo;
  readonly outcome: ToolOutcome;
  readonly fate: MutationRunFate;
}

export type MutationLaunch =
  | {
      readonly kind: 'started';
      readonly dir: string;
      /** The live run, filled as Infection prints. */
      readonly run: MutationRun;
      /** Why an earlier Infection process of this Testo process may still run: the reason for `B:302`. */
      readonly lingering?: string;
      readonly finished: Promise<MutationRunResult>;
      /** Settles once the Infection process is gone; after [finished] when a stop went unconfirmed. */
      readonly released: Promise<void>;
      stop(): Promise<ToolOutcome>;
      /** Whether a stop went unconfirmed and Infection has not closed since (criterion 9). */
      readonly holdsProcess: boolean;
    }
  | { readonly kind: 'refused'; readonly message: string };

/**
 * Starts mutation testing of one Testo process (spec S9, criteria 6, 9, 12, 26; `KI:TestoMutationService.kt:140-201`):
 * leases the run's inputs, copies the reports into the new run's folder, runs Infection there with its stream recorded,
 * and when it ends applies its text log, then keeps the run in the archive and prunes the older ones, or discards a
 * failed run. The lease ends once the process is known to be gone, so S7 keeps the Testo run until then.
 */
export function startMutationRun(spec: MutationLaunchSpec): MutationLaunch {
  const now = spec.now ?? Date.now;
  const toInterpreter = spec.toInterpreter ?? ((hostPath: string) => hostPath);
  const toHost = spec.toHost ?? ((interpreterPath: string) => interpreterPath);
  const root = path.join(spec.runFolder, `p${String(spec.processIndex)}`, ARCHIVE_DIR);
  const lingering = spec.archive.unconfirmedRun(root)?.reason;
  const startedAt = now();
  const dir = newRunDir(root, startedAt);
  const lease = spec.archive.protectRunInputs(spec.runFolder, dir);
  if ('refused' in lease) {
    return { kind: 'refused', message: lease.refused };
  }
  try {
    return launched(spec, lease.release, { root, dir, startedAt, lingering, now, toInterpreter, toHost });
  } catch (error) {
    // Nothing runs after a throw here (the stream log could not be opened): a kept lease would keep the Testo run
    // busy for the session, never cleaned up or cleared (criterion 27).
    lease.release();
    throw error;
  }
}

/** Where a launched run lives and the clock and path mappings it uses. */
interface LaunchContext {
  readonly root: string;
  readonly dir: string;
  readonly startedAt: number;
  readonly lingering: string | undefined;
  readonly now: () => number;
  readonly toInterpreter: (hostPath: string) => string;
  readonly toHost: (interpreterPath: string) => string | undefined;
}

/** Runs Infection for a run whose inputs [release] lets go. */
function launched(spec: MutationLaunchSpec, release: () => void, context: LaunchContext): MutationLaunch {
  const { root, dir, startedAt, lingering, now, toInterpreter, toHost } = context;
  const run = new MutationRun();
  const localPaths = new Map<string, string>();
  const fingerprints = new Map<string, string>();
  const recorder = new Recorder(dir);
  const stream = new MutationStream(run, {
    onLine: (line) => {
      recorder.line(line);
    },
    onFile: (file) => {
      const local = toHost(file.path);
      if (local === undefined) {
        return;
      }
      localPaths.set(file.path, local);
      const fingerprint = fingerprintOf(local);
      if (fingerprint !== undefined) {
        fingerprints.set(file.path, fingerprint);
      }
    },
    ...(spec.onChange === undefined ? {} : { onChange: spec.onChange }),
  });
  const output = spec.staging?.outputDir(dir, startedAt) ?? dir;
  const coverage = path.join(output, COVERAGE_COPY);
  let info: MutationRunInfo = {
    title: spec.title,
    startedAt,
    exitCode: null,
    stopped: false,
    rerunStopped: false,
    unconfirmedAt: 0,
    localPaths,
    fingerprints,
  };
  let ended = false;
  let gone: () => void = () => undefined;
  const released = new Promise<void>((resolve) => {
    gone = resolve;
  });

  const onReleased = (): void => {
    // The process is gone: staged outputs come back before the text log is read, for kept and unconfirmed runs alike.
    for (const problem of spec.staging?.collect(dir, output, startedAt) ?? []) {
      run.appendLog(problem);
    }
    release();
    gone();
    if (!ended || info.unconfirmedReason === undefined) {
      return;
    }
    // Its process is gone: the summary no longer warns the next start.
    info = withoutUnconfirmed(info);
    spec.archive.writeSummary(dir, run, info);
  };

  let infection: ReturnType<typeof startInfection>;
  try {
    assembleCoverage(spec.reports, coverage);
    const args = infectionArguments({
      coverage: toInterpreter(coverage),
      sourceFiles: coveredSourceFiles(spec.reports.coverageXml),
      htmlReport: toInterpreter(path.join(output, HTML_REPORT)),
      textLog: toInterpreter(path.join(output, TEXT_LOG)),
      ...(spec.settings === undefined ? {} : { settings: spec.settings }),
      ...(spec.filter === undefined ? {} : { filter: spec.filter }),
    });
    infection = startRunInfection(spec, run, { args, startedAt, stream, coverage, onReleased });
  } catch (error) {
    // The reports could not be copied: nothing was started, so the inputs go at once.
    const reason = error instanceof Error ? error.message : String(error);
    run.appendLog(reason);
    const failed: ToolOutcome = { kind: 'notStarted', reason };
    infection = { ended: Promise.resolve(failed), stop: () => Promise.resolve(failed), holdsProcess: false };
    onReleased();
  }

  const finished = infection.ended.then((outcome): MutationRunResult => {
    recorder.close();
    try {
      applyTextLog(run, parseTextLog(readFileSync(path.join(dir, TEXT_LOG), 'utf8')));
    } catch {
      // Infection wrote no text log: the mutants keep the stream's own snippets.
    }
    const stopped = outcome.kind === 'stopped' || outcome.kind === 'unconfirmed';
    const exitCode = outcome.kind === 'exited' || outcome.kind === 'stopped' ? outcome.exitCode : null;
    const failureReason = outcome.kind === 'notStarted' || outcome.kind === 'unconfirmed' ? outcome.reason : undefined;
    info = {
      ...info,
      finishedAt: now(),
      exitCode,
      stopped,
      ...(failureReason === undefined ? {} : { failureReason }),
      ...(outcome.kind === 'unconfirmed' ? { unconfirmedReason: outcome.reason, unconfirmedAt: now() } : {}),
    };
    ended = true;
    const fate = mutationRunFate({ stopped, exitCode, mutants: run.mutants.length });
    if (fate === 'discard') {
      spec.archive.discard(dir);
    } else {
      spec.archive.writeSummary(dir, run, info);
      spec.archive.prune(root);
    }
    return { run, info, outcome, fate };
  });

  return {
    kind: 'started',
    dir,
    run,
    ...(lingering === undefined ? {} : { lingering }),
    finished,
    released,
    stop: () => infection.stop(),
    get holdsProcess() {
      return infection.holdsProcess;
    },
  };
}

/** What a mutation run and its reruns start Infection with (criteria 9, 18). */
export type InfectionHost = Pick<MutationLaunchSpec, 'command' | 'cwd' | 'environment' | 'stop' | 'spawn' | 'killTree' | 'stopTimeoutMs'>;

/** One start of Infection for [run]: what it writes, where its coverage copy is, and what runs once its process is gone. */
export interface RunInfectionStart {
  readonly args: readonly string[];
  readonly startedAt: number;
  readonly stream: MutationStream;
  readonly coverage: string;
  readonly onReleased: () => void;
}

/** Starts Infection on [host] for [run], with its warnings and every unconfirmed stop in the run's log. */
export function startRunInfection(host: InfectionHost, run: MutationRun, start: RunInfectionStart): ReturnType<typeof startInfection> {
  const stopMutation = host.stop;
  return startInfection({
    command: host.command(start.args, start.startedAt),
    cwd: host.cwd,
    ...(host.environment === undefined ? {} : { environment: host.environment }),
    stream: start.stream,
    coverage: start.coverage,
    onReleased: start.onReleased,
    ...(stopMutation === undefined ? {} : { stopInContainer: (closed: Promise<void>) => stopMutation(closed, start.startedAt) }),
    warn: (message) => {
      run.appendLog(message);
    },
    // B:300 on every unconfirmed stop, a later «Use Stop to try again» too (`KI:TestoToolProcess.kt:38-44`).
    onUnconfirmed: (reason) => {
      run.appendLog(unconfirmedText(reason));
    },
    ...(host.spawn === undefined ? {} : { spawn: host.spawn }),
    ...(host.killTree === undefined ? {} : { killTree: host.killTree }),
    ...(host.stopTimeoutMs === undefined ? {} : { stopTimeoutMs: host.stopTimeoutMs }),
  });
}

/** [info] without the unconfirmed stop of a process that has closed since. */
export function withoutUnconfirmed(info: MutationRunInfo): MutationRunInfo {
  const copy: { -readonly [K in keyof MutationRunInfo]: MutationRunInfo[K] } = { ...info, unconfirmedAt: 0 };
  delete copy.unconfirmedReason;
  return copy;
}
