import * as path from 'node:path';
import type { RunManifest } from '../runManifest';
import type { ProcessReports } from './coverageCopy';
import { mutationTitle } from './model';
import { findInfection, infectionCandidates, missingHint, notFoundMessage, readiness } from './readiness';
import { readinessNotice, type SetupNotice } from './setupNotices';

/** A start of mutation testing on process [processIndex] of the Testo run in [runFolder]. */
export interface StartRequest {
  readonly manifest: RunManifest | undefined;
  readonly runFolder: string;
  readonly processIndex: number;
  /** The Testo script on the host; Infection is looked for next to it first. */
  readonly testoExecutable: string;
  /** The directory Testo runs in for the process's workspace folder now; undefined when that folder is not open. */
  readonly cwd: string | undefined;
  /** Whether a mutation run of this process is in progress. */
  readonly busy: boolean;
  /** The start follows a run of the Mutation profile, whose cancelled end shows nothing. */
  readonly afterProfileRun: boolean;
  /** Why the preset the run recorded cannot mutate now (spec S14, criteria 5, 6). */
  readonly refusal?: string;
  readonly isFile?: (file: string) => boolean;
}

/** What a start does (spec S9, criteria 3–5; `KI:TestoMutationService.kt:121-145`). */
export type StartDecision =
  | { readonly kind: 'start'; readonly reports: ProcessReports; readonly infection: string; readonly cwd: string }
  /** A mutation run of the process is in progress: the Mutations view shows it instead (criterion 5). */
  | { readonly kind: 'showLive' }
  /** A refusal or a readiness hint (criteria 3, 4), with the buttons of spec S13, criterion 16. */
  | ({ readonly kind: 'notice' } & SetupNotice)
  | { readonly kind: 'silent' };

export function mutationStart(request: StartRequest): StartDecision {
  if (request.busy) {
    return { kind: 'showLive' };
  }
  if (request.refusal !== undefined) {
    return { kind: 'notice', severity: 'error', text: request.refusal, actions: [] };
  }
  const { manifest, processIndex } = request;
  const ready = readiness(manifest, processIndex, path.join(request.runFolder, `p${String(processIndex)}`), request.isFile);
  if (ready.kind === 'missing') {
    if (request.afterProfileRun && manifest?.cancelled === true) {
      return { kind: 'silent' };
    }
    return { kind: 'notice', ...readinessNotice(`${mutationTitle(manifest?.label ?? '')}. ${missingHint(ready.missing)}.`) };
  }
  // readiness() is ready only for a process the manifest holds. An imported run may name any directory: Infection
  // starts only where Testo runs here.
  const recorded = manifest?.processes?.[processIndex]?.cwd ?? '';
  const cwd = request.cwd;
  if (cwd === undefined || !sameDirectory(recorded, cwd)) {
    const here = cwd === undefined ? 'its workspace folder is not open' : `Testo runs in ${cwd} here`;
    return { kind: 'notice', severity: 'error', text: `${mutationTitle(manifest?.label ?? '')}. The run was made in ${recorded}, and ${here}. Run the tests here first.`, actions: [] };
  }
  const infection = findInfection(request.testoExecutable, cwd, request.isFile);
  if (infection === undefined) {
    return { kind: 'notice', severity: 'error', text: notFoundMessage(infectionCandidates(request.testoExecutable, cwd)), actions: ['checkSetup'] };
  }
  return { kind: 'start', reports: { coverageXml: ready.coverageXml, junit: ready.junit }, infection, cwd };
}

function sameDirectory(left: string, right: string): boolean {
  const key = (dir: string): string => {
    const slashed = path.posix.normalize(dir.replace(/\\/g, '/')).replace(/\/+$/, '');
    return /^[A-Za-z]:\//.test(slashed) ? slashed.toLowerCase() : slashed;
  };
  return key(left) === key(right);
}

/** The mutation runs in progress, one per process of a Testo run (criterion 5). */
export class LiveMutationRuns<T> {
  private readonly runs = new Map<string, T>();
  private readonly starting = new Set<string>();
  /** Called after each change of what is busy: a reservation, its end, a run's start and its end. */
  onChange: () => void = () => undefined;

  /** Whether process [index] of [runFolder] has a run in progress or a start under way. */
  busy(runFolder: string, index: number): boolean {
    const key = keyOf(runFolder, index);
    return this.runs.has(key) || this.starting.has(key);
  }

  /** Marks a start of process [index] as under way, before its first await; false when the process is busy. */
  reserve(runFolder: string, index: number): boolean {
    if (this.busy(runFolder, index)) {
      return false;
    }
    this.starting.add(keyOf(runFolder, index));
    this.onChange();
    return true;
  }

  /** Ends a reservation whose start made no run. */
  unreserve(runFolder: string, index: number): void {
    if (this.starting.delete(keyOf(runFolder, index))) {
      this.onChange();
    }
  }

  /** Holds [run] of process [index] of [runFolder] until [finished] settles. */
  add(runFolder: string, index: number, run: T, finished: Promise<unknown>): void {
    const key = keyOf(runFolder, index);
    this.starting.delete(key);
    this.runs.set(key, run);
    this.onChange();
    const release = (): void => {
      if (this.runs.get(key) === run) {
        this.runs.delete(key);
        this.onChange();
      }
    };
    finished.then(release, release);
  }

  get(runFolder: string, index: number): T | undefined {
    return this.runs.get(keyOf(runFolder, index));
  }
}

function keyOf(runFolder: string, index: number): string {
  return path.join(path.resolve(runFolder), `p${String(index)}`);
}
