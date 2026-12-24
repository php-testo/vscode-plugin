import { mutationScore, type MutatedFile, type Mutant } from './model';
import { mayLingerText } from './process';

/** One Infection process of a rerun: a mutant by its `--id`, or a whole file by its path filter (spec S9, criterion 18). */
export type RerunUnit = { readonly kind: 'one'; readonly mutant: Mutant } | { readonly kind: 'file'; readonly file: MutatedFile };

/**
 * The processes that rerun [targets] (`KI:TestoMutationService.kt:536-539`). `--id` takes one ID, so each mutant is a
 * process of its own, unless it is one of two or more targets that make up a whole file: those are one process over
 * the file. Not with [wholeFiles] off, for `--git-diff-lines` replaces the filter with the changed files.
 */
export function rerunUnits(files: readonly MutatedFile[], targets: readonly Mutant[], wholeFiles: boolean): RerunUnit[] {
  const wanted = new Set(targets);
  const byFile = new Map<string, Mutant[]>();
  for (const target of targets) {
    byFile.set(target.file, [...(byFile.get(target.file) ?? []), target]);
  }
  return [...byFile].flatMap(([filePath, mutants]): RerunUnit[] => {
    const whole = files.find((each) => each.path === filePath);
    if (wholeFiles && whole !== undefined && mutants.length > 1 && whole.mutants.every((each) => wanted.has(each))) {
      return [{ kind: 'file', file: whole }];
    }
    return mutants.map((mutant) => ({ kind: 'one', mutant }));
  });
}

/** The coverage's own spelling of [filePath], one of [sources]: the longest the path ends with. */
export function sourceOf(filePath: string, sources: readonly string[]): string | undefined {
  const normalized = filePath.replace(/\\/g, '/');
  return sources
    .filter((source) => normalized === source || normalized.endsWith(`/${source}`))
    .reduce<string | undefined>((longest, source) => (longest === undefined || source.length > longest.length ? source : longest), undefined);
}

/** How a rerun ended, for its notification. */
export interface RerunEnd {
  readonly rerun: readonly Mutant[];
  readonly missing: number;
  readonly stopped: boolean;
  readonly failure?: string;
  /** Why an earlier Infection process of the run may still be running. */
  readonly lingering?: string;
}

export interface RerunNotice {
  readonly severity: 'info' | 'warning' | 'error';
  readonly text: string;
}

/** The notification of an ended rerun (`B:193-195`, `B:184`, `B:302`; `KI:TestoMutationService.kt:432-456`). */
export function rerunNotice(end: RerunEnd): RerunNotice {
  const score = rerunScore(end.rerun);
  if (end.failure !== undefined) {
    const failed = `Rerunning mutants failed: ${end.failure.trimEnd().replace(/\.+$/, '')}. They keep their earlier statuses.`;
    return { severity: 'error', text: lines(score, failed, end.lingering === undefined ? undefined : mayLingerText(end.lingering)) };
  }
  if (end.stopped) {
    return { severity: 'info', text: lines(score, 'Stopped') };
  }
  if (end.missing > 0) {
    const notFound = `${String(end.missing)} not found: their code has changed since the run, which gives them other IDs. Run mutation testing again`;
    return { severity: 'warning', text: lines(score, notFound) };
  }
  return { severity: 'info', text: lines(score) };
}

function rerunScore(rerun: readonly Mutant[]): string | undefined {
  if (rerun.length === 0) {
    return undefined;
  }
  const score = mutationScore(rerun.flatMap((mutant) => (mutant.status === undefined ? [] : [mutant.status])));
  return `Rerun: ${String(score.defeated)} killed, ${String(score.escaped)} escaped of ${String(rerun.length)}`;
}

function lines(...each: (string | undefined)[]): string {
  return each.filter((line) => line !== undefined).join('\n');
}
