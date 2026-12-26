import { formatElapsed } from '../../panel/model/timings';
import type { RunColour } from '../historyRows';
import type { MutationSummary } from './archiveSummary';
import { progressText, type Mutant, type MutationRun } from './model';
import { STATUS_LABELS } from './view';

const SEPARATOR = '  ·  ';

/**
 * The view message of a run with a score (`B:197`), or before any (`B:198`); elapsed in whole seconds, left out when
 * the run's time is not known.
 */
export function summaryText(run: MutationRun, elapsedMs: number | undefined): string {
  const score = run.score();
  const done = String(run.finishedCount());
  const total = String(Math.max(run.expected, run.mutants.length));
  const elapsed = elapsedMs === undefined ? [] : [`${String(Math.floor(elapsedMs / 1000))}s`];
  if (score.msi === undefined) {
    return [progressText(run), ...elapsed].join(SEPARATOR);
  }
  const covered = String(score.coveredMsi ?? 0);
  return [`MSI ${String(score.msi)}%`, `covered ${covered}%`, `${String(score.escaped)} escaped`, `${done} of ${total}`, ...elapsed].join(SEPARATOR);
}

/**
 * The view message of a failed run (`B:199-200`, `B:186`): [detail]'s first line, the rest being in the output. VS Code
 * has no output pane under the view, so B:200 says where the output opens (spec S9 0.4, criterion 12).
 */
export function failedSummary(detail: string, hasOutput: boolean, discarded: boolean): string {
  const first = (detail.split('\n')[0] ?? '').trimEnd().replace(/[.:]+$/, '');
  return [
    `Mutation testing failed: ${first}.`,
    ...(hasOutput ? ['Show Output opens it.'] : []),
    ...(discarded ? ['The run is not kept in the history.'] : []),
  ].join(' ');
}

/** What «Select Mutation Run…» shows of an archived or live run (criterion 15). */
export interface PickerRun {
  /** The label of the Testo run it mutated. */
  readonly testoRun: string;
  /** That Testo run's verdict, when known. */
  readonly verdict?: string;
  readonly msi?: number;
  readonly finished: number;
  readonly mutants: number;
  readonly escaped: number;
  readonly elapsedMs: number;
  readonly running?: boolean;
}

/** One line of the run picker (`KI:TestoMutationCell.kt:436-444`, `B:224,229-230`). */
export function pickerText(run: PickerRun): string {
  const progress = run.running === true
    ? [`Mutants ${String(run.finished)}/${String(run.mutants)}`]
    : run.msi === undefined
      ? []
      : [`MSI ${String(run.msi)}%`];
  return [
    run.testoRun,
    ...(run.verdict === undefined ? [] : [run.verdict]),
    ...progress,
    ...(run.escaped > 0 ? [`${String(run.escaped)} escaped`] : []),
    formatElapsed(run.elapsedMs),
  ].join(SEPARATOR);
}

/** Pinned runs first, then the others; newest first within each (criterion 15). */
export function pickerOrder<T extends { readonly dir: string; readonly startedAt: number }>(runs: readonly T[], pinned: ReadonlySet<string>): T[] {
  const newest = [...runs].sort((a, b) => b.startedAt - a.startedAt);
  return [...newest.filter((run) => pinned.has(run.dir)), ...newest.filter((run) => !pinned.has(run.dir))];
}

/**
 * How a kept mutation run ended (spec S15, criterion 2), as IDEA judges it (`KI:TestoMutationModel.kt:357-363`): failed
 * with a failure reason; cancelled when the user stopped it or its rerun; failed when a mutant escaped or Infection gave
 * up before its first mutant; else passed. Exit 0 with no mutant found nothing to mutate, which is an answer.
 */
export function mutationOutcome(
  summary: Pick<MutationSummary, 'stopped' | 'rerunStopped' | 'exitCode' | 'failureReason' | 'escaped' | 'mutants'>,
): RunColour {
  if (summary.failureReason !== undefined) {
    return 'failed';
  }
  if (summary.stopped || summary.rerunStopped) {
    return 'cancelled';
  }
  const endedBeforeFirstMutant = summary.exitCode !== 0 && summary.mutants === 0;
  return summary.escaped > 0 || endedBeforeFirstMutant ? 'failed' : 'passed';
}

/** The icon of a «Mutation Runs» row (criterion 2): a spinner while it runs, a pin when pinned, else its outcome. */
export type RunRowIcon = RunColour | 'running' | 'pinned';

export function runRowIcon(
  entry: { readonly dir: string; readonly outcome?: RunColour; readonly picker: { readonly running?: boolean } },
  pinned: ReadonlySet<string>,
): RunRowIcon {
  if (entry.picker.running === true) {
    return 'running';
  }
  if (pinned.has(entry.dir)) {
    return 'pinned';
  }
  return entry.outcome ?? 'failed';
}

/** What the row menu of «Mutation Runs» depends on (criterion 6). */
export interface RunRowState {
  readonly pinned: boolean;
  /** Infection mutates the run, or reruns some of its mutants. */
  readonly running: boolean;
  /** The run wrote its HTML report. */
  readonly report: boolean;
}

/** The context value of a «Mutation Runs» row, as `testoMutationRun-<pinned|unpinned>-<running|idle>[-report]` (criterion 6). */
export function runRowContext(state: RunRowState): string {
  return ['testoMutationRun', state.pinned ? 'pinned' : 'unpinned', state.running ? 'running' : 'idle', ...(state.report ? ['report'] : [])].join('-');
}

/** The description of a «Mutation Runs» row: its start [time], and «· shown» for the run «Mutations» shows (criteria 2, 3). */
export function runRowDescription(time: string, shown: boolean): string {
  return shown ? `${time} · shown` : time;
}

/** A test that killed or covered a mutant. */
export interface MutantTest {
  readonly fqcn: string;
  readonly method: string;
}

/** The tests of one mutant: those whose failure killed it and those that ran over its lines (criterion 16). */
export interface MutantTests {
  readonly killing: readonly MutantTest[];
  readonly covering: readonly MutantTest[];
}

/** What a mutant's tooltip needs beside the mutant. */
export interface MutantTooltipContext {
  readonly fileName: string;
  /** The 0-based line of the mutant in its local file. */
  readonly line?: number;
  readonly applied: boolean;
  readonly changed: boolean;
  readonly tests?: MutantTests;
  /** Its run ended without its result, and no rerun judges it now (#673). */
  readonly unfinished?: boolean;
}

/** The tooltip's status line of a mutant an ended run left without a result. */
const UNFINISHED_TEXT = 'Unfinished: the run ended before its result';

/** `B:222`. */
export const FILE_CHANGED_TEXT =
  'Changed since this mutation run: its mutants may no longer match the code, and a rerun may not find them. Run mutation testing again to refresh them';

/** A mutant's tooltip (criterion 16; `KI:TestoMutationPanel.kt:390-414`, `B:203-207,215`); its output is «Show Output»'s. */
export function mutantTooltip(mutant: Mutant, context: MutantTooltipContext): string {
  const lines = [mutant.mutatorClass, mutant.status !== undefined ? STATUS_LABELS[mutant.status] : context.unfinished === true ? UNFINISHED_TEXT : 'Running'];
  if (mutant.previousStatus !== undefined && mutant.previousStatus !== mutant.status) {
    lines.push(`Before the rerun: ${STATUS_LABELS[mutant.previousStatus]}`);
  }
  lines.push(context.line === undefined ? context.fileName : `${context.fileName}:${String(context.line + 1)}`);
  lines.push(`Mutation ID: ${mutant.hash}`);
  if (context.applied) {
    lines.push('Applied to the file: Revert Mutation puts the original code back');
  } else if (context.changed) {
    lines.push(FILE_CHANGED_TEXT);
  }
  if (mutant.durationMs !== undefined) {
    lines.push(`Took ${String(mutant.durationMs)} ms`);
  }
  const tests = (title: string, list: readonly MutantTest[] | undefined): void => {
    if (list !== undefined && list.length > 0) {
      lines.push('', `${title} ${String(list.length)} ${list.length === 1 ? 'test' : 'tests'}:`, ...list.map((test) => `  ${test.fqcn}::${test.method}`));
    }
  };
  tests('Killed by', context.tests?.killing);
  tests('Covered by', context.tests?.covering);
  return lines.join('\n');
}
