import { spawn } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readdirSync, rmSync } from 'node:fs';
import * as path from 'node:path';
import { TEXT_LOG } from './archive';
import { COVERAGE_COPY, HTML_REPORT } from './launch';
import { processCommand, type ProcessCommand } from '../containerCommand';
import { killCommand, readPid, waitForPid } from '../containerStop';
import type { PathMapper } from '../pathMapping';
import { nodeStagingFs, RunStaging, STAGING_FOLDER, stagingPaths } from '../staging';

/** What runs Infection for one process of a Testo run, on the host or through `testo.commandPrefix` (spec S10, criterion 21). */
export interface InfectionContainerInput {
  /** `testo.commandPrefix`; empty when not set. */
  readonly prefix: readonly string[];
  readonly php: string;
  readonly phpOptions: readonly string[];
  /** Infection's executable on the host. */
  readonly executable: string;
  readonly mapper: PathMapper;
  /** The working directory on the host. */
  readonly cwd: string;
  /** The Testo run that Infection mutates against. */
  readonly runId: string;
  readonly processIndex: number;
  /** Variables the extension sets for PHP; under a prefix they go through `env`. */
  readonly variables?: Readonly<Record<string, string>>;
  /** Reads the pid file; Node's unless a test gives another. */
  readonly readText?: (file: string) => string | undefined;
  /** Starts the kill command and forgets it; Node's unless a test gives another. */
  readonly spawnKill?: (file: string, args: readonly string[], cwd: string) => void;
}

/** Where Infection writes when the container cannot reach the run folder, and how its outputs come back (criterion 21). */
export interface MutationStaging {
  /**
   * The folder the mutation run started at [startedAt] writes to on the host: [runDir] when the container reaches it,
   * else a staging folder. Makes the folder of the run's pid file either way.
   */
  outputDir(runDir: string, startedAt: number): string;
  /**
   * Copies the staged outputs Infection wrote back to [runDir], deletes the staged folder and the pid file of the run
   * started at [startedAt]; gives what could not be done.
   */
  collect(runDir: string, outputDir: string, startedAt: number): string[];
}

/** Stops Infection in the container once its wrapper wrote a pid, while [closed] has not settled; gives that pid. */
export type StopInContainer = (closed: Promise<void>) => Promise<string | undefined>;

/** [StopInContainer] for the mutation run started at [startedAt], whose wrapper writes its own pid file. */
export type StopMutationInContainer = (closed: Promise<void>, startedAt: number) => Promise<string | undefined>;

/** How Infection runs for [InfectionContainerInput]: the parts `MutationLaunchSpec` takes. */
export interface InfectionContainer {
  /** `<php> <options> <infection> <args>` for the mutation run started at [startedAt], through the prefix and its pid wrapper when one is set. */
  command(args: readonly string[], startedAt: number): ProcessCommand;
  /** A host path as Infection names it. */
  toInterpreter(hostPath: string): string;
  /** A path Infection names, on the host; undefined outside every mapping. */
  toHost(interpreterPath: string): string | undefined;
  /** Undefined unless a prefix is set. */
  readonly staging: MutationStaging | undefined;
  /** Undefined unless a prefix is set. */
  readonly stop: StopMutationInContainer | undefined;
}

/** The file the wrapper of the mutation run started at [startedAt] writes Infection's pid to: `.testo-staging/<run>/p<N>/infection/<ms>/infection.pid`. */
export function infectionPidFile(cwd: string, runId: string, processIndex: number, startedAt: number): string {
  return `${mutationFolder(cwd, runId, processIndex, startedAt)}/infection.pid`;
}

/** `.testo-staging/<run>/p<N>/infection/<ms>`: the run's pid file, and its outputs when the container cannot reach the run folder. */
function mutationFolder(cwd: string, runId: string, processIndex: number, startedAt: number): string {
  return `${stagingPaths(cwd, runId, processIndex).process}/infection/${String(startedAt)}`;
}

/** A path as the interpreter names it on the host: itself without mappings, undefined where no mapping reaches it. */
export function hostPathOf(mapper: PathMapper): (interpreterPath: string) => string | undefined {
  return (interpreterPath) => {
    if (!mapper.active) {
      return interpreterPath;
    }
    const host = mapper.toHost(interpreterPath);
    return mapper.isMapped(host) ? host : undefined;
  };
}

export function infectionContainer(input: InfectionContainerInput): InfectionContainer {
  const { mapper } = input;
  return {
    command: (args, startedAt) =>
      processCommand({
        prefix: input.prefix,
        php: input.php,
        phpOptions: input.phpOptions,
        script: input.executable,
        testoArguments: args,
        mapper,
        cwd: input.cwd,
        pidFile: infectionPidFile(input.cwd, input.runId, input.processIndex, startedAt),
        ...(input.variables === undefined ? {} : { variables: input.variables }),
      }),
    toInterpreter: (hostPath) => mapper.toContainer(hostPath),
    toHost: hostPathOf(mapper),
    staging: input.prefix.length === 0 ? undefined : staging(input),
    stop: input.prefix.length === 0 ? undefined : stopper(input),
  };
}

/** The outputs Infection writes that the run keeps; its coverage copy is an input and is not copied back. */
const KEPT_OUTPUTS = [HTML_REPORT, TEXT_LOG];

/**
 * Staging of spec S10 criteria 18-20 for Infection. Before the start: `.testo-staging/.gitignore` and
 * `p<N>/infection/<ms>/`, for the wrapper's pid file and, when the container cannot reach the run folder, the outputs.
 * Once the process is gone: the report and text log come back, the coverage copy, the pid file and the staged folder go,
 * then each folder up to `.testo-staging` that is left empty. A file that cannot be copied stays, with the folders that
 * hold it.
 */
function staging(input: InfectionContainerInput): MutationStaging {
  const paths = stagingPaths(input.cwd, input.runId, input.processIndex);
  const runStaging = new RunStaging(input.runId, nodeStagingFs);
  return {
    outputDir: (runDir, startedAt) => {
      runStaging.prepare(input.cwd, input.processIndex);
      const staged = mutationFolder(input.cwd, input.runId, input.processIndex, startedAt);
      mkdirSync(staged, { recursive: true });
      return input.mapper.isMapped(runDir) ? runDir : staged;
    },
    collect: (runDir, outputDir, startedAt) => {
      const folder = mutationFolder(input.cwd, input.runId, input.processIndex, startedAt);
      const warnings: string[] = [];
      const removeFailures: string[] = [];
      /** [kind] tree: a folder and what it holds; folder: an empty folder; file: a file, when it is there. */
      const remove = (target: string, kind: 'tree' | 'folder' | 'file'): void => {
        try {
          if (kind === 'tree') {
            rmSync(target, { recursive: true, force: true });
          } else if (kind === 'folder') {
            nodeStagingFs.removeFolder(target);
          } else if (existsSync(target)) {
            nodeStagingFs.removeFile(target);
          }
        } catch (error) {
          removeFailures.push(`Could not remove ${path.posix.relative(paths.root, target)} from ${STAGING_FOLDER}: ${messageOf(error)}. If the container runs as root, add -u <uid>:<gid> to testo.commandPrefix.`);
        }
      };
      if (outputDir !== runDir) {
        let kept = false;
        for (const name of KEPT_OUTPUTS) {
          const from = `${outputDir}/${name}`;
          if (!existsSync(from)) {
            // Infection stopped or failed before it: the run reads the output's absence as it does without a container.
            continue;
          }
          try {
            copyFileSync(from, `${runDir}/${name}`);
          } catch (error) {
            kept = true;
            warnings.push(`Could not copy ${path.posix.relative(paths.root, from)} from ${STAGING_FOLDER}: ${messageOf(error)}.`);
          }
        }
        // The coverage copy is an input: it goes once Infection exited, even beside a report that stays (criterion 21).
        remove(kept ? `${outputDir}/${COVERAGE_COPY}` : outputDir, 'tree');
      }
      remove(infectionPidFile(input.cwd, input.runId, input.processIndex, startedAt), 'file');
      for (const empty of [folder, `${paths.process}/infection`, paths.process, paths.run]) {
        if (isEmptyFolder(empty)) {
          remove(empty, 'folder');
        }
      }
      const left = existsSync(paths.root) ? readdirSync(paths.root) : [];
      if (left.length === 1 && left[0] === '.gitignore') {
        remove(`${paths.root}/.gitignore`, 'file');
        remove(paths.root, 'folder');
      }
      return [...warnings, ...removeFailures.slice(0, 1)];
    },
  };
}

function isEmptyFolder(folder: string): boolean {
  return existsSync(folder) && readdirSync(folder).length === 0;
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** The stop of spec S10 criterion 13 for Infection: the kill script through the prefix, with the pid its wrapper wrote. */
function stopper(input: InfectionContainerInput): StopMutationInContainer {
  const readText = input.readText ?? nodeStagingFs.readText;
  const spawnKill = input.spawnKill ?? nodeSpawnKill;
  return async (closed, startedAt) => {
    const pidFile = infectionPidFile(input.cwd, input.runId, input.processIndex, startedAt);
    const pid = await waitForPid(() => readPid(readText(pidFile)), closed);
    if (pid !== undefined) {
      const kill = killCommand(input.prefix, input.mapper.toContainer(input.cwd), pid);
      spawnKill(kill.file, kill.args, input.cwd);
    }
    return pid;
  };
}

function nodeSpawnKill(file: string, args: readonly string[], cwd: string): void {
  try {
    spawn(file, [...args], { cwd, stdio: 'ignore' }).on('error', () => undefined);
  } catch {
    // The client cannot start: the local process tree is still ended by the caller.
  }
}
