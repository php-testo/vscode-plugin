import * as path from 'node:path';
import type { RunManifest } from '../runManifest';
import type { ProcessReports } from './coverageCopy';
import { findInfection, infectionCandidates, missingHint, notFoundMessage, readiness } from './readiness';

/** A start of mutation testing on process [processIndex] of the Testo run in [runFolder]. */
export interface StartRequest {
  readonly manifest: RunManifest | undefined;
  readonly runFolder: string;
  readonly processIndex: number;
  /** The Testo script on the host; Infection is looked for next to it first. */
  readonly testoExecutable: string;
  /** Whether a mutation run of this process is in progress. */
  readonly busy: boolean;
  /** The start follows a run of the Mutation profile, whose cancelled end shows nothing. */
  readonly afterProfileRun: boolean;
  readonly isFile?: (file: string) => boolean;
}

/** What a start does (spec S9, criteria 3–5; `KI:TestoMutationService.kt:121-145`). */
export type StartDecision =
  | { readonly kind: 'start'; readonly reports: ProcessReports; readonly infection: string; readonly cwd: string }
  /** A mutation run of the process is in progress: the Mutations view shows it instead (criterion 5). */
  | { readonly kind: 'showLive' }
  | { readonly kind: 'notice'; readonly severity: 'info' | 'error'; readonly text: string }
  | { readonly kind: 'silent' };

export function mutationStart(request: StartRequest): StartDecision {
  if (request.busy) {
    return { kind: 'showLive' };
  }
  const { manifest, processIndex } = request;
  const ready = readiness(manifest, processIndex, path.join(request.runFolder, `p${String(processIndex)}`), request.isFile);
  if (ready.kind === 'missing') {
    if (request.afterProfileRun && manifest?.cancelled === true) {
      return { kind: 'silent' };
    }
    return { kind: 'notice', severity: 'info', text: `Mutation testing: ${manifest?.label ?? ''}. ${missingHint(ready.missing)}.` };
  }
  // readiness() is ready only for a process the manifest holds.
  const cwd = manifest?.processes?.[processIndex]?.cwd ?? '';
  const infection = findInfection(request.testoExecutable, cwd, request.isFile);
  if (infection === undefined) {
    return { kind: 'notice', severity: 'error', text: notFoundMessage(infectionCandidates(request.testoExecutable, cwd)) };
  }
  return { kind: 'start', reports: { coverageXml: ready.coverageXml, junit: ready.junit }, infection, cwd };
}

/** The mutation runs in progress, one per process of a Testo run (criterion 5). */
export class LiveMutationRuns<T> {
  private readonly runs = new Map<string, T>();

  /** Holds [run] of process [index] of [runFolder] until [finished] settles. */
  add(runFolder: string, index: number, run: T, finished: Promise<unknown>): void {
    const key = keyOf(runFolder, index);
    this.runs.set(key, run);
    const release = (): void => {
      if (this.runs.get(key) === run) {
        this.runs.delete(key);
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
