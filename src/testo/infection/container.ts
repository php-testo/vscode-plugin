import { spawn } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, rmSync } from 'node:fs';
import { TEXT_LOG } from './archive';
import { HTML_REPORT } from './launch';
import { processCommand, type ProcessCommand } from '../containerCommand';
import { killCommand, readPid, waitForPid } from '../containerStop';
import type { PathMapper } from '../pathMapping';
import { nodeStagingFs, stagingPaths } from '../staging';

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
  /** The folder Infection writes to on the host: [runDir] when the container reaches it, else a staging folder. */
  outputDir(runDir: string, startedAt: number): string;
  /** Copies the staged outputs Infection wrote back to [runDir] and deletes the staged folder; gives what could not be done. */
  collect(runDir: string, outputDir: string): string[];
}

/** Stops Infection in the container once its wrapper wrote a pid, while [closed] has not settled; gives that pid. */
export type StopInContainer = (closed: Promise<void>) => Promise<string | undefined>;

/** How Infection runs for [InfectionContainerInput]: the parts `MutationLaunchSpec` takes. */
export interface InfectionContainer {
  /** `<php> <options> <infection> <args>`, through the prefix and the pid wrapper when one is set. */
  command(args: readonly string[]): ProcessCommand;
  /** A host path as Infection names it. */
  toInterpreter(hostPath: string): string;
  /** A path Infection names, on the host; undefined outside every mapping. */
  toHost(interpreterPath: string): string | undefined;
  /** Undefined unless a prefix is set. */
  readonly staging: MutationStaging | undefined;
  /** Undefined unless a prefix is set. */
  readonly stop: StopInContainer | undefined;
}

/** The file the wrapper writes Infection's pid to: `.testo-staging/<run>/p<N>/infection.pid`. */
export function infectionPidFile(cwd: string, runId: string, processIndex: number): string {
  return `${stagingPaths(cwd, runId, processIndex).process}/infection.pid`;
}

export function infectionContainer(input: InfectionContainerInput): InfectionContainer {
  const { mapper } = input;
  return {
    command: (args) =>
      processCommand({
        prefix: input.prefix,
        php: input.php,
        phpOptions: input.phpOptions,
        script: input.executable,
        testoArguments: args,
        mapper,
        cwd: input.cwd,
        pidFile: infectionPidFile(input.cwd, input.runId, input.processIndex),
        ...(input.variables === undefined ? {} : { variables: input.variables }),
      }),
    toInterpreter: (hostPath) => mapper.toContainer(hostPath),
    toHost: (interpreterPath) => {
      if (!mapper.active) {
        return interpreterPath;
      }
      const host = mapper.toHost(interpreterPath);
      return mapper.isMapped(host) ? host : undefined;
    },
    staging: input.prefix.length === 0 ? undefined : staging(input),
    stop: input.prefix.length === 0 ? undefined : stopper(input),
  };
}

/** The outputs Infection writes that the run keeps; its coverage copy is an input and is not copied back. */
const KEPT_OUTPUTS = [HTML_REPORT, TEXT_LOG];

/**
 * Staging of spec S10 criteria 18-19 for Infection: the run folder when the container reaches it, else
 * `.testo-staging/<run>/p<N>/infection/<ms>/`. The process folder is made either way, for the wrapper's pid file.
 */
function staging(input: InfectionContainerInput): MutationStaging {
  const processFolder = stagingPaths(input.cwd, input.runId, input.processIndex).process;
  return {
    outputDir: (runDir, startedAt) => {
      mkdirSync(processFolder, { recursive: true });
      if (input.mapper.isMapped(runDir)) {
        return runDir;
      }
      const staged = `${processFolder}/infection/${String(startedAt)}`;
      mkdirSync(staged, { recursive: true });
      return staged;
    },
    collect: (runDir, outputDir) => {
      if (outputDir === runDir) {
        return [];
      }
      const problems: string[] = [];
      for (const name of KEPT_OUTPUTS) {
        const from = `${outputDir}/${name}`;
        if (!existsSync(from)) {
          // Infection stopped or failed before it: the run reads the output's absence as it does without a container.
          continue;
        }
        try {
          copyFileSync(from, `${runDir}/${name}`);
        } catch (error) {
          problems.push(`Could not copy ${from}: ${error instanceof Error ? error.message : String(error)}`);
        }
      }
      try {
        rmSync(outputDir, { recursive: true, force: true });
      } catch (error) {
        problems.push(`Could not delete ${outputDir}: ${error instanceof Error ? error.message : String(error)}`);
      }
      return problems;
    },
  };
}

/** The stop of spec S10 criterion 13 for Infection: the kill script through the prefix, with the pid its wrapper wrote. */
function stopper(input: InfectionContainerInput): StopInContainer {
  const pidFile = infectionPidFile(input.cwd, input.runId, input.processIndex);
  const readText = input.readText ?? nodeStagingFs.readText;
  const spawnKill = input.spawnKill ?? nodeSpawnKill;
  return async (closed) => {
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
