import type { Mutant, MutantStatus } from './model';
import { STATUS_LABELS } from './view';

/** A mark's status: a mutant's, or `running` for one with no status yet. */
export type MarkStatus = MutantStatus | 'running';

/** Worst first: what the tests let through, then what they could not judge, then what they caught (`KI:TestoMutationEditorMarks.kt:295-306`). */
const SEVERITY: readonly MarkStatus[] = [
  'escaped',
  'timedOut',
  'error',
  'syntaxError',
  'notCovered',
  'running',
  'killed',
  'killedBySa',
  'skipped',
  'ignored',
];

/** The statuses the user can hide from the marks, in the order of their toggles (`KI:TestoMutationEditorMarks.kt:310`). */
export const MARK_STATUSES: readonly MutantStatus[] = SEVERITY.filter((status): status is MutantStatus => status !== 'running');

/** A position in a document: a 0-based line and a UTF-16 column. */
export interface MarkPosition {
  readonly line: number;
  readonly character: number;
}

/** The mutants of one line, worst first. */
export interface LineMark {
  readonly line: number;
  readonly worst: MarkStatus;
  readonly mutants: readonly Mutant[];
}

/** The code of an escaped mutant. */
export interface Underline {
  readonly start: MarkPosition;
  readonly end: MarkPosition;
  readonly mutant: Mutant;
}

export interface FileMarks {
  readonly lines: readonly LineMark[];
  readonly underlines: readonly Underline[];
}

/** The status a mark shows for [mutant]. */
export function markStatus(mutant: Mutant): MarkStatus {
  return mutant.status ?? 'running';
}

function severity(mutant: Mutant): number {
  return SEVERITY.indexOf(markStatus(mutant));
}

/**
 * The marks of a file that still holds the bytes [content] Infection mutated (criterion 23): one per line a shown
 * mutant starts on, and an underline over each escaped mutant's code. Infection's end is the node's last byte.
 */
export function fileMarks(mutants: readonly Mutant[], content: Buffer, hidden: ReadonlySet<MutantStatus>): FileMarks {
  const positions = new BytePositions(content);
  const byLine = new Map<number, Mutant[]>();
  const underlines: Underline[] = [];
  for (const mutant of mutants) {
    if (mutant.status !== undefined && hidden.has(mutant.status)) {
      continue;
    }
    const start = mutant.start === undefined ? undefined : positions.at(mutant.start);
    if (start === undefined || mutant.start === undefined) {
      continue;
    }
    byLine.set(start.line, [...(byLine.get(start.line) ?? []), mutant]);
    const end = positions.at(Math.min((mutant.end ?? mutant.start) + 1, content.length));
    if (mutant.status === 'escaped' && end !== undefined && (end.line > start.line || end.character > start.character)) {
      underlines.push({ start, end, mutant });
    }
  }
  const lines = [...byLine]
    .sort(([a], [b]) => a - b)
    .map(([line, onLine]): LineMark => {
      const sorted = [...onLine].sort((a, b) => severity(a) - severity(b));
      return { line, worst: markStatus(sorted[0] as Mutant), mutants: sorted };
    });
  return { lines, underlines };
}

/** The numbers the editor shows for the marked lines of a file, from 1, as VS Code's `editorLineNumber` (spec S18, criterion 10). */
export function markedLineNumbers(marks: FileMarks | undefined): number[] {
  return (marks?.lines ?? []).map((each) => each.line + 1);
}

/** The 0-based line of the line-number menu's argument `{ lineNumber, uri }`, whose number starts at 1 (spec S18, assumption 4). */
export function lineOfMenuArgument(argument: unknown): number | undefined {
  const lineNumber: unknown = typeof argument === 'object' && argument !== null && 'lineNumber' in argument ? argument.lineNumber : undefined;
  return typeof lineNumber === 'number' && Number.isInteger(lineNumber) && lineNumber >= 1 ? lineNumber - 1 : undefined;
}

/** What a marked line offers (criterion 24): its title, its mutants worst first, and their rerun. */
export interface LineMenu {
  readonly title: string;
  readonly entries: readonly { readonly label: string; readonly mutant: Mutant }[];
  readonly rerun: string;
}

/** `B:264`, `B:265`, the status labels of `B:234-243`. */
export function lineMenu(line: number, mutants: readonly Mutant[]): LineMenu {
  const sorted = [...mutants].sort((a, b) => severity(a) - severity(b));
  return {
    title: `Mutants on Line ${String(line + 1)}`,
    entries: sorted.map((mutant) => ({ label: `${mutant.status === undefined ? 'Running' : STATUS_LABELS[mutant.status]} · ${mutant.mutator}`, mutant })),
    rerun: `Rerun These Mutants (${String(mutants.length)})`,
  };
}

/** The folder of the mutation run the editor marks: the shown one, else the newest of [catalog]; none while [enabled] is off. */
export function markedRun(enabled: boolean, shown: string | undefined, catalog: readonly { readonly dir: string; readonly startedAt: number }[]): string | undefined {
  if (!enabled) {
    return undefined;
  }
  if (shown !== undefined) {
    return shown;
  }
  return [...catalog].sort((a, b) => b.startedAt - a.startedAt)[0]?.dir;
}

/** The hidden statuses as stored: known names only. */
export function parseHiddenStatuses(stored: unknown): Set<MutantStatus> {
  const known = new Set<string>(MARK_STATUSES);
  return new Set(Array.isArray(stored) ? stored.filter((each): each is MutantStatus => typeof each === 'string' && known.has(each)) : []);
}

/** Line and UTF-16 column of each UTF-8 byte offset of a file. */
class BytePositions {
  private readonly lineStarts: number[] = [0];

  constructor(private readonly content: Buffer) {
    for (let index = content.indexOf(0x0a); index >= 0; index = content.indexOf(0x0a, index + 1)) {
      this.lineStarts.push(index + 1);
    }
  }

  /** The position of byte [offset]; undefined past the end. */
  at(offset: number): MarkPosition | undefined {
    if (offset < 0 || offset > this.content.length) {
      return undefined;
    }
    let line = 0;
    let after = this.lineStarts.length;
    while (after - line > 1) {
      const middle = (line + after) >>> 1;
      if ((this.lineStarts[middle] as number) <= offset) {
        line = middle;
      } else {
        after = middle;
      }
    }
    const lineStart = this.lineStarts[line] as number;
    return { line, character: this.content.subarray(lineStart, offset).toString('utf8').length };
  }
}

/** A command a marked line offers, as a hover link or a Code Action. */
export interface LineAction {
  readonly title: string;
  readonly command: string;
  readonly arguments: readonly unknown[];
}

/** What the single mutant of a line allows, and whether its run can be rerun now. */
export interface LineAllows {
  readonly apply: boolean;
  readonly ignore: boolean;
  readonly rerun: boolean;
}

/**
 * The actions of a marked [line] of the mutation run in [dir] (criterion 24, `KI:TestoMutationEditorMarks.kt:228-263`):
 * a link per mutant that reveals it, «Rerun These Mutants (N)», and for a single mutant Apply (`B:208`) and Ignore
 * (`B:212`) where [allows] says so.
 */
export function lineActions(dir: string, line: number, mutants: readonly Mutant[], allows: LineAllows): { readonly title: string; readonly actions: readonly LineAction[] } {
  const menu = lineMenu(line, mutants);
  const single = mutants.length === 1 ? mutants[0] : undefined;
  const actions: LineAction[] = [
    ...menu.entries.map((entry) => ({ title: entry.label, command: 'testo.mutations.revealMutant', arguments: [dir, entry.mutant.nodeId] })),
    ...(allows.rerun ? [{ title: menu.rerun, command: 'testo.mutations.rerunLine', arguments: [dir, mutants.map((mutant) => mutant.nodeId)] }] : []),
    ...(single !== undefined && allows.apply ? [{ title: 'Apply Mutation', command: 'testo.mutations.applyMutant', arguments: [dir, single.nodeId] }] : []),
    ...(single !== undefined && allows.ignore ? [{ title: 'Ignore This Statement', command: 'testo.mutations.ignoreMutant', arguments: [dir, single.nodeId] }] : []),
  ];
  return { title: menu.title, actions };
}
