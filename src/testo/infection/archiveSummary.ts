import { readFileSync } from 'node:fs';
import * as path from 'node:path';
import { isRecord } from '../jsonShape';
import type { MutantStatus, MutationRun } from './model';

/** A mutation run's summary in its folder. */
export const SUMMARY_FILE = 'mutation.json';

/** What the stream of a mutation run does not tell: how and when it ended, and its files as they were. */
export interface MutationRunInfo {
  readonly title: string;
  readonly startedAt: number;
  /** Undefined while the run goes on. */
  readonly finishedAt?: number;
  readonly exitCode: number | null;
  readonly stopped: boolean;
  readonly rerunStopped: boolean;
  readonly failureReason?: string;
  /** Why ending Infection could not be confirmed (criterion 9); its process may still run. */
  readonly unconfirmedReason?: string;
  readonly unconfirmedAt: number;
  /** Interpreter path to host path of each mutated file. */
  readonly localPaths: ReadonlyMap<string, string>;
  /** SHA-256 of each mutated file when it was mutated, by interpreter path. */
  readonly fingerprints: ReadonlyMap<string, string>;
}

/** A file's mutants by status, and when they were last judged: the run's start, or its latest rerun of them. */
export interface FileScore {
  readonly counts: Readonly<Partial<Record<MutantStatus, number>>>;
  readonly at: number;
}

/** `mutation.json` (`KI:TestoMutationArchive.kt:152-172`). */
export interface MutationSummary {
  readonly title: string;
  readonly startedAt: number;
  /** 0 when the run never wrote its end. */
  readonly finishedAt: number;
  readonly exitCode: number | null;
  readonly stopped: boolean;
  readonly rerunStopped: boolean;
  readonly failureReason?: string;
  readonly unconfirmedReason?: string;
  readonly unconfirmedAt: number;
  readonly expected: number;
  readonly localPaths: Readonly<Record<string, string>>;
  readonly msi: number | null;
  readonly escaped: number;
  readonly mutants: number;
  readonly fingerprints: Readonly<Record<string, string>>;
  /** Each file whose mutants all finished, by interpreter path. */
  readonly scores: Readonly<Record<string, FileScore>>;
}

/** `mutation.json` of [dir]; undefined when it is missing or not a JSON object. Fields of the wrong type take defaults. */
export function readSummary(dir: string): MutationSummary | undefined {
  let value: unknown;
  try {
    value = JSON.parse(readFileSync(path.join(dir, SUMMARY_FILE), 'utf8'));
  } catch {
    return undefined;
  }
  if (!isRecord(value)) {
    return undefined;
  }
  const failureReason = optionalString(value['failureReason']);
  const unconfirmedReason = optionalString(value['unconfirmedReason']);
  return {
    title: typeof value['title'] === 'string' ? value['title'] : '',
    startedAt: whole(value['startedAt']),
    finishedAt: whole(value['finishedAt']),
    exitCode: integerOrNull(value['exitCode']),
    stopped: value['stopped'] === true,
    rerunStopped: value['rerunStopped'] === true,
    ...(failureReason === undefined ? {} : { failureReason }),
    ...(unconfirmedReason === undefined ? {} : { unconfirmedReason }),
    unconfirmedAt: whole(value['unconfirmedAt']),
    expected: whole(value['expected']),
    localPaths: stringRecord(value['localPaths']),
    msi: integerOrNull(value['msi']),
    escaped: whole(value['escaped']),
    mutants: whole(value['mutants']),
    fingerprints: stringRecord(value['fingerprints']),
    scores: fileScores(value['scores']),
  };
}

/**
 * The summary of [run] written at [now]; [scoredAt] says when each fully finished file was judged. The file scores are
 * built with Object.fromEntries: a path as a plain key could be `__proto__` and set the prototype.
 */
export function summaryOf(run: MutationRun, info: MutationRunInfo, now: number, scoredAt: (file: string) => number): MutationSummary {
  const score = run.score();
  const scores = Object.fromEntries(
    run.files
      .filter((file) => file.mutants.length > 0 && file.mutants.every((mutant) => mutant.finished && mutant.status !== undefined))
      .map((file): [string, FileScore] => {
        const counts: Partial<Record<MutantStatus, number>> = {};
        for (const mutant of file.mutants) {
          if (mutant.status !== undefined) {
            counts[mutant.status] = (counts[mutant.status] ?? 0) + 1;
          }
        }
        return [file.path, { counts, at: scoredAt(file.path) }];
      }),
  );
  return {
    title: info.title,
    startedAt: info.startedAt,
    finishedAt: info.finishedAt ?? now,
    exitCode: info.exitCode,
    stopped: info.stopped,
    rerunStopped: info.rerunStopped,
    ...(info.failureReason === undefined ? {} : { failureReason: info.failureReason }),
    ...(info.unconfirmedReason === undefined ? {} : { unconfirmedReason: info.unconfirmedReason }),
    unconfirmedAt: info.unconfirmedAt,
    expected: run.expected,
    localPaths: Object.fromEntries(run.files.flatMap((file) => {
      const local = info.localPaths.get(file.path);
      return local === undefined ? [] : [[file.path, local]];
    })),
    msi: score.msi ?? null,
    escaped: score.escaped,
    mutants: run.mutants.length,
    fingerprints: Object.fromEntries(info.fingerprints),
    scores,
  };
}

/** The run info a summary gives back. */
export function infoOf(summary: MutationSummary): MutationRunInfo {
  return {
    title: summary.title,
    startedAt: summary.startedAt,
    finishedAt: summary.finishedAt,
    exitCode: summary.exitCode,
    stopped: summary.stopped,
    rerunStopped: summary.rerunStopped,
    ...(summary.failureReason === undefined ? {} : { failureReason: summary.failureReason }),
    ...(summary.unconfirmedReason === undefined ? {} : { unconfirmedReason: summary.unconfirmedReason }),
    unconfirmedAt: summary.unconfirmedAt,
    localPaths: new Map(Object.entries(summary.localPaths)),
    fingerprints: new Map(Object.entries(summary.fingerprints)),
  };
}

function integerOrNull(value: unknown): number | null {
  return typeof value === 'number' && Number.isInteger(value) ? value : null;
}

function whole(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : 0;
}

function optionalString(value: unknown): string | undefined {
  return typeof value === 'string' ? value : undefined;
}

function stringRecord(value: unknown): Record<string, string> {
  if (!isRecord(value)) {
    return {};
  }
  return Object.fromEntries(Object.entries(value).filter((entry): entry is [string, string] => typeof entry[1] === 'string'));
}

const STATUSES: ReadonlySet<string> = new Set<MutantStatus>([
  'killed',
  'killedBySa',
  'escaped',
  'timedOut',
  'error',
  'syntaxError',
  'notCovered',
  'skipped',
  'ignored',
]);

function isStatus(value: string): value is MutantStatus {
  return STATUSES.has(value);
}

/** The file scores of a summary; Object.fromEntries keeps a `__proto__` key JSON.parse made an own entry. */
function fileScores(value: unknown): Record<string, FileScore> {
  if (!isRecord(value)) {
    return {};
  }
  return Object.fromEntries(
    Object.entries(value).flatMap(([file, score]): [string, FileScore][] => {
      if (!isRecord(score) || !isRecord(score['counts'])) {
        return [];
      }
      const counts = Object.fromEntries(
        Object.entries(score['counts']).filter(
          (entry): entry is [MutantStatus, number] => isStatus(entry[0]) && typeof entry[1] === 'number' && Number.isInteger(entry[1]),
        ),
      );
      return [[file, { counts, at: whole(score['at']) }]];
    }),
  );
}
