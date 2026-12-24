import { readFileSync } from 'node:fs';
import * as path from 'node:path';
import type { ProcessCommand } from '../containerCommand';
import { newRerunDir, Recorder, TEXT_LOG, type MutationArchive, type MutationRunInfo } from './archive';
import { infectionArguments, pathFilterOf } from './arguments';
import type { MutationStaging, StopMutationInContainer } from './container';
import { assembleCoverage, coveredSourceFiles, type ProcessReports } from './coverageCopy';
import { COVERAGE_COPY, withoutUnconfirmed } from './launch';
import { applyTextLog, endedBeforeFirstMutant, failedText, restartMutant, type Mutant, type MutantStatus, type MutationRun } from './model';
import { startInfection, unconfirmedText, type KillTree, type SpawnTool, type ToolOutcome } from './process';
import { rerunUnits, sourceOf, type RerunUnit } from './rerun';
import type { InfectionSettings } from './settings';
import { MutationStream } from './stream';
import { parseTextLog } from './textLog';

/** A rerun of finished mutants of a kept mutation run (spec S9, criterion 18; `KI:TestoMutationService.kt:273-391`). */
export interface RerunSpec {
  readonly archive: MutationArchive;
  /** The Testo run folder, `runs/<id>`. */
  readonly runFolder: string;
  /** The kept mutation run's folder. */
  readonly dir: string;
  readonly run: MutationRun;
  readonly info: MutationRunInfo;
  readonly targets: readonly Mutant[];
  readonly reports: ProcessReports;
  readonly command: (args: readonly string[], startedAt: number) => ProcessCommand;
  readonly cwd: string;
  readonly environment?: Readonly<Record<string, string | undefined>>;
  readonly settings?: InfectionSettings;
  /** The mutation run's own path filter, when it was narrowed to a file or folder (criterion 7). */
  readonly filter?: string;
  readonly toInterpreter?: (hostPath: string) => string;
  readonly staging?: MutationStaging;
  readonly stop?: StopMutationInContainer;
  readonly onChange?: () => void;
  readonly now?: () => number;
  readonly spawn?: SpawnTool;
  readonly killTree?: KillTree;
  readonly stopTimeoutMs?: number;
}

/** How a rerun ended. */
export interface RerunResult {
  /** The targets a process reported. */
  readonly rerun: readonly Mutant[];
  /** The targets none did, which keep what they had: stopped before their turn, or given another ID by changed code. */
  readonly missing: number;
  readonly stopped: boolean;
  /** Why the rerun failed; the units after the failed one did not run. */
  readonly failure?: string;
  /** Why its stop went unconfirmed: the Infection process may still run, and `holdsProcess` says until when (criterion 9). */
  readonly unconfirmed?: string;
  readonly info: MutationRunInfo;
}

export interface MutantRerun {
  readonly finished: Promise<RerunResult>;
  stop(): Promise<void>;
  /** Whether a stop went unconfirmed and its Infection process has not closed since (criterion 9). */
  readonly holdsProcess: boolean;
  /** Settles once the rerun has finished and no Infection process of it is left: the process is free again. */
  readonly released: Promise<void>;
}

interface Running {
  stop(): Promise<ToolOutcome>;
  readonly holdsProcess: boolean;
}

/**
 * Reruns the finished [RerunSpec.targets] one process per {@link rerunUnits} entry, each into its own `reruns/<ms>/`
 * without HTML, and updates them in place; stops at the first failure, and rewrites the run's summary at the end.
 */
export function rerunMutants(spec: RerunSpec): MutantRerun {
  const targets = [...new Set(spec.targets)].filter((mutant) => mutant.finished);
  const before = new Map(targets.map((mutant) => [mutant, { status: mutant.status, previous: mutant.previousStatus }]));
  targets.forEach(restartMutant);
  spec.onChange?.();
  const state = { stopRequested: false };
  let running: Running | undefined;
  const now = spec.now ?? Date.now;
  const rescored = new Set<string>();
  let info: MutationRunInfo | undefined;
  let release: () => void = () => undefined;
  const released = new Promise<void>((resolve) => {
    release = resolve;
  });
  const writeSummary = (): void => {
    if (info === undefined) {
      return;
    }
    try {
      spec.archive.writeSummary(spec.dir, spec.run, info, rescored);
    } catch (error) {
      // The result still counts (`KI:TestoMutationService.kt:339-340`); the summary tells it again after the next run.
      spec.run.appendLog(`Could not update the summary of ${spec.dir}: ${error instanceof Error ? error.message : String(error)}`);
    }
  };
  // The process of an unconfirmed stop closed: the summary no longer warns the next start, as launch.ts does.
  const onProcessGone = (): void => {
    if (info === undefined) {
      return;
    }
    if (info.unconfirmedReason !== undefined) {
      info = withoutUnconfirmed(info);
      writeSummary();
    }
    release();
  };

  const finished = (async (): Promise<RerunResult> => {
    let failure: string | undefined;
    let unconfirmed: string | undefined;
    try {
      const sources = coveredSourcesOf(spec.reports);
      const wholeFiles = spec.filter !== undefined || spec.settings?.scope !== 'git-lines';
      for (const unit of rerunUnits(spec.run.files, targets, wholeFiles)) {
        if (state.stopRequested) {
          break;
        }
        const end = await rerunUnit(spec, unit, sources, (each) => {
          running = each;
        }, onProcessGone);
        failure = end.failure;
        unconfirmed = end.unconfirmed;
        if (unconfirmed !== undefined) {
          break;
        }
        if (failure !== undefined) {
          spec.run.appendLog(failure);
          break;
        }
      }
    } catch (error) {
      failure = error instanceof Error ? error.message : String(error);
      spec.run.appendLog(failure);
    }
    const missing = targets.filter((mutant) => !mutant.finished);
    for (const mutant of missing) {
      restore(mutant, before.get(mutant));
    }
    const rerun = targets.filter((mutant) => !missing.includes(mutant));
    rerun.forEach((mutant) => rescored.add(mutant.file));
    const ended: MutationRunInfo = {
      ...spec.info,
      rerunStopped: state.stopRequested,
      ...(unconfirmed === undefined || running?.holdsProcess !== true ? {} : { unconfirmedReason: unconfirmed, unconfirmedAt: now() }),
    };
    info = ended;
    writeSummary();
    if (running?.holdsProcess !== true) {
      release();
    }
    spec.onChange?.();
    return {
      rerun,
      missing: missing.length,
      stopped: state.stopRequested,
      ...(failure === undefined ? {} : { failure }),
      ...(unconfirmed === undefined ? {} : { unconfirmed }),
      info: ended,
    };
  })();

  return {
    finished,
    stop: async () => {
      state.stopRequested = true;
      await running?.stop();
    },
    get holdsProcess() {
      return running?.holdsProcess ?? false;
    },
    released,
  };
}

function coveredSourcesOf(reports: ProcessReports): string[] {
  try {
    return coveredSourceFiles(reports.coverageXml);
  } catch {
    return [];
  }
}

function restore(mutant: Mutant, was: { readonly status: MutantStatus | undefined; readonly previous: MutantStatus | undefined } | undefined): void {
  if (was?.status === undefined) {
    delete mutant.status;
  } else {
    mutant.status = was.status;
  }
  if (was?.previous === undefined) {
    delete mutant.previousStatus;
  } else {
    mutant.previousStatus = was.previous;
  }
  mutant.finished = true;
}

/** How one unit ended: [failure] when Infection did not answer (its folder discarded), [unconfirmed] for a stop not confirmed. */
interface UnitEnd {
  readonly failure?: string;
  readonly unconfirmed?: string;
}

/** Reruns one unit in its own folder; [onGone] hears that its process closed, after its inputs were released. */
async function rerunUnit(
  spec: RerunSpec,
  unit: RerunUnit,
  sources: readonly string[],
  onStart: (running: Running) => void,
  onGone: () => void,
): Promise<UnitEnd> {
  const now = spec.now ?? Date.now;
  const toInterpreter = spec.toInterpreter ?? ((hostPath: string) => hostPath);
  const startedAt = now();
  const dir = newRerunDir(spec.dir, startedAt);
  const lease = spec.archive.protectRunInputs(spec.runFolder, dir);
  if ('refused' in lease) {
    return { failure: lease.refused };
  }
  const unitTargets = unit.kind === 'one' ? [unit.mutant] : unit.file.mutants;
  const output = spec.staging?.outputDir(dir, startedAt) ?? dir;
  const coverage = path.join(output, COVERAGE_COPY);
  const recorder = new Recorder(dir);
  const stream = new MutationStream(spec.run, {
    rerun: true,
    onLine: (line) => {
      recorder.line(line);
    },
    ...(spec.onChange === undefined ? {} : { onChange: spec.onChange }),
  });
  const onReleased = (): void => {
    for (const problem of spec.staging?.collect(dir, output, startedAt) ?? []) {
      spec.run.appendLog(problem);
    }
    lease.release();
    onGone();
  };
  let outcome: ToolOutcome;
  try {
    assembleCoverage(spec.reports, coverage);
    const file = unit.kind === 'one' ? sourceOf(unit.mutant.file, sources) : undefined;
    const args = infectionArguments({
      coverage: toInterpreter(coverage),
      sourceFiles: sources,
      textLog: toInterpreter(path.join(output, TEXT_LOG)),
      ...(spec.settings === undefined ? {} : { settings: spec.settings }),
      ...(unit.kind === 'one'
        ? { mutant: { id: unit.mutant.hash, ...(file === undefined ? {} : { file }) } }
        : { filter: pathFilterOf(unit.file.path) }),
    });
    const stopMutation = spec.stop;
    const infection = startInfection({
      command: spec.command(args, startedAt),
      cwd: spec.cwd,
      ...(spec.environment === undefined ? {} : { environment: spec.environment }),
      stream,
      coverage,
      onReleased,
      ...(stopMutation === undefined ? {} : { stopInContainer: (closed: Promise<void>) => stopMutation(closed, startedAt) }),
      warn: (message) => {
        spec.run.appendLog(message);
      },
      onUnconfirmed: (reason) => {
        spec.run.appendLog(unconfirmedText(reason));
      },
      ...(spec.spawn === undefined ? {} : { spawn: spec.spawn }),
      ...(spec.killTree === undefined ? {} : { killTree: spec.killTree }),
      ...(spec.stopTimeoutMs === undefined ? {} : { stopTimeoutMs: spec.stopTimeoutMs }),
    });
    onStart(infection);
    outcome = await infection.ended;
  } catch (error) {
    recorder.close();
    onReleased();
    spec.archive.discard(dir);
    return { failure: error instanceof Error ? error.message : String(error) };
  }
  recorder.close();
  try {
    applyTextLog(spec.run, parseTextLog(readFileSync(path.join(dir, TEXT_LOG), 'utf8')));
  } catch {
    // Infection wrote no text log: the mutants keep the stream's own snippets.
  }
  const stopped = outcome.kind === 'stopped' || outcome.kind === 'unconfirmed';
  const exitCode = outcome.kind === 'exited' || outcome.kind === 'stopped' ? outcome.exitCode : null;
  if (outcome.kind === 'unconfirmed') {
    return { unconfirmed: outcome.reason };
  }
  if (stopped || !endedBeforeFirstMutant(exitCode, unitTargets.filter((mutant) => mutant.finished).length)) {
    return {};
  }
  spec.archive.discard(dir);
  return { failure: outcome.kind === 'notStarted' ? outcome.reason : failedText(exitCode) };
}
