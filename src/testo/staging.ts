import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmdirSync, unlinkSync, writeFileSync } from 'node:fs';
import * as path from 'node:path';
import { readPid } from './containerStop';
import { normalizePath } from './locationHint';
import type { PathMapper } from './pathMapping';

/** The folder in the working directory that the container can reach (spec S10, criterion 18). */
export const STAGING_FOLDER = '.testo-staging';

/** Where one process of a run stages its files on the host, with forward slashes. */
export interface StagingPaths {
  /** `<working directory>/.testo-staging` */
  readonly root: string;
  /** `<root>/<run id>` */
  readonly run: string;
  /** `<run>/p<N>`: outputs the run folder cannot take from the container. */
  readonly process: string;
  /** `<run>/p<N>.pid`: the pid the wrapper writes (criterion 9). */
  readonly pidFile: string;
}

export function stagingPaths(cwd: string, runId: string, index: number): StagingPaths {
  const root = path.posix.join(normalizePath(cwd), STAGING_FOLDER);
  const run = `${root}/${runId}`;
  return { root, run, process: `${run}/p${String(index)}`, pidFile: `${run}/p${String(index)}.pid` };
}

/** The file operations staging needs; the tests make some of them fail. */
export interface StagingFs {
  readonly mkdirp: (folder: string) => void;
  readonly writeFile: (file: string, text: string) => void;
  readonly readText: (file: string) => string | undefined;
  readonly exists: (file: string) => boolean;
  readonly entries: (folder: string) => readonly { readonly name: string; readonly folder: boolean }[];
  /** Copies [from] to [to], making the folders of [to]. */
  readonly copyFile: (from: string, to: string) => void;
  readonly removeFile: (file: string) => void;
  /** Removes an empty folder. */
  readonly removeFolder: (folder: string) => void;
}

export const nodeStagingFs: StagingFs = {
  mkdirp: (folder) => mkdirSync(folder, { recursive: true }),
  writeFile: (file, text) => {
    writeFileSync(file, text);
  },
  readText: (file) => {
    try {
      return readFileSync(file, 'utf8');
    } catch {
      return undefined;
    }
  },
  exists: existsSync,
  entries: (folder) =>
    existsSync(folder) ? readdirSync(folder, { withFileTypes: true }).map((entry) => ({ name: entry.name, folder: entry.isDirectory() })) : [],
  copyFile: (from, to) => {
    mkdirSync(path.dirname(to), { recursive: true });
    copyFileSync(from, to);
  },
  removeFile: unlinkSync,
  removeFolder: rmdirSync,
};

const GITIGNORE = '.gitignore';

/** The staging folders of one run's processes under a prefix: made before each start, emptied after each close. */
export class RunStaging {
  private removeFailureShown = false;

  constructor(
    private readonly runId: string,
    private readonly fs: StagingFs,
  ) {}

  /** Makes `p<N>/` and `.testo-staging/.gitignore` before process [index] starts in [cwd] (criterion 18). */
  prepare(cwd: string, index: number): StagingPaths {
    const paths = stagingPaths(cwd, this.runId, index);
    this.fs.mkdirp(paths.process);
    const gitignore = `${paths.root}/${GITIGNORE}`;
    if (!this.fs.exists(gitignore)) {
      this.fs.writeFile(gitignore, '*\n');
    }
    return paths;
  }

  /** The pid the wrapper of process [index] wrote; undefined when it wrote none yet. */
  readPid(cwd: string, index: number): string | undefined {
    return readPid(this.fs.readText(stagingPaths(cwd, this.runId, index).pidFile));
  }

  /**
   * After process [index] closed its output (criterion 19): copies its staged files into [processFolder] (its
   * `<run folder>/p<N>/`, undefined when the run has none), removes them, its folder and pid file, then the run's
   * folder and `.testo-staging` when nothing else is left in them. A file it could not copy stays, and so do the
   * folders that hold it. Returns the warnings to show (criteria 20, 25).
   */
  cleanUp(cwd: string, index: number, processFolder: string | undefined): string[] {
    const paths = stagingPaths(cwd, this.runId, index);
    const warnings: string[] = [];
    const named = (file: string): string => path.posix.relative(paths.root, file);
    const removeFailures: string[] = [];
    const remove = (file: string, folder: boolean): void => {
      try {
        if (folder) {
          this.fs.removeFolder(file);
        } else {
          this.fs.removeFile(file);
        }
      } catch (error) {
        removeFailures.push(`Could not remove ${named(file)} from ${STAGING_FOLDER}: ${reason(error)}. If the container runs as root, add -u <uid>:<gid> to testo.commandPrefix.`);
      }
    };
    const empty = (folder: string): void => {
      for (const entry of this.fs.entries(folder)) {
        const file = `${folder}/${entry.name}`;
        if (entry.folder) {
          empty(file);
          continue;
        }
        if (processFolder !== undefined) {
          try {
            this.fs.copyFile(file, path.posix.join(normalizePath(processFolder), path.posix.relative(paths.process, file)));
          } catch (error) {
            warnings.push(`Could not copy ${named(file)} from ${STAGING_FOLDER}: ${reason(error)}.`);
            continue;
          }
        }
        remove(file, false);
      }
      if (this.fs.exists(folder) && this.fs.entries(folder).length === 0) {
        remove(folder, true);
      }
    };
    empty(paths.process);
    if (this.fs.exists(paths.pidFile)) {
      remove(paths.pidFile, false);
    }
    if (this.fs.exists(paths.run) && this.fs.entries(paths.run).length === 0) {
      remove(paths.run, true);
    }
    const left = this.fs.entries(paths.root);
    if (left.length === 1 && left[0]?.name === GITIGNORE) {
      remove(`${paths.root}/${GITIGNORE}`, false);
      remove(paths.root, true);
    }
    const [firstFailure] = removeFailures;
    if (firstFailure !== undefined && !this.removeFailureShown) {
      this.removeFailureShown = true;
      warnings.push(firstFailure);
    }
    return warnings;
  }
}

function reason(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * The folder a process writes its outputs to, as the process names it (criterion 18): under a prefix ([staged] set),
 * its run folder [processFolder] mapped when the container reaches it, else the staging folder mapped; without a prefix
 * the run folder as it is.
 */
export function outputFolder(processFolder: string, staged: StagingPaths | undefined, mapper: PathMapper): string {
  if (staged === undefined) {
    return processFolder;
  }
  return mapper.isMapped(processFolder) ? mapper.toContainer(processFolder) : mapper.toContainer(staged.process);
}
