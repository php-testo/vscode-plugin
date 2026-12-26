/** A span of a line by UTF-16 offsets: the part of a changed line that differs from its pair. */
export interface LineMark {
  readonly start: number;
  readonly end: number;
}

export type DiffLineKind = 'same' | 'removed' | 'added';

/** A line of the unified diff, with its 1-based line number on each side it belongs to. */
export interface UnifiedLine {
  readonly kind: DiffLineKind;
  readonly text: string;
  readonly original?: number;
  readonly mutated?: number;
  /** Set on a changed line that has a pair on the other side. */
  readonly mark?: LineMark;
}

/** One side of a Side by Side row. */
export interface SideCell {
  readonly number: number;
  readonly text: string;
  readonly kind: DiffLineKind;
  readonly mark?: LineMark;
}

/** A Side by Side row; a side is missing where the other has more changed lines. */
export interface SideRow {
  readonly original?: SideCell;
  readonly mutated?: SideCell;
}

export interface SnippetDiff {
  readonly unified: readonly UnifiedLine[];
  readonly sideBySide: readonly SideRow[];
}

/**
 * The line diff of a mutant's [original] and [mutated] snippets, both numbered from [firstLine] (1 when unknown). A
 * snippet is a few lines, so a plain LCS table is enough.
 */
export function snippetDiff(original: string, mutated: string, firstLine: number | undefined): SnippetDiff {
  const left = linesOf(original);
  const right = linesOf(mutated);
  const unified: UnifiedLine[] = [];
  const sideBySide: SideRow[] = [];
  const first = firstLine ?? 1;
  let removed: SideCell[] = [];
  let added: SideCell[] = [];
  const flush = (): void => {
    const pairs = Array.from({ length: Math.max(removed.length, added.length) }, (_, row) => paired(removed[row], added[row]));
    for (const [was, now] of pairs) {
      sideBySide.push({ ...(was === undefined ? {} : { original: was }), ...(now === undefined ? {} : { mutated: now }) });
    }
    unified.push(
      ...pairs.flatMap(([was]) => (was === undefined ? [] : [unifiedOf(was, 'original')])),
      ...pairs.flatMap(([, now]) => (now === undefined ? [] : [unifiedOf(now, 'mutated')])),
    );
    removed = [];
    added = [];
  };
  for (const step of lineSteps(left, right)) {
    if (step.kind === 'same') {
      flush();
      const text = left[step.left] ?? '';
      unified.push({ kind: 'same', text, original: first + step.left, mutated: first + step.right });
      sideBySide.push({ original: { number: first + step.left, text, kind: 'same' }, mutated: { number: first + step.right, text, kind: 'same' } });
    } else if (step.kind === 'removed') {
      removed.push({ number: first + step.left, text: left[step.left] ?? '', kind: 'removed' });
    } else {
      added.push({ number: first + step.right, text: right[step.right] ?? '', kind: 'added' });
    }
  }
  flush();
  return { unified, sideBySide };
}

type Step =
  | { readonly kind: 'same'; readonly left: number; readonly right: number }
  | { readonly kind: 'removed'; readonly left: number }
  | { readonly kind: 'added'; readonly right: number };

/** The steps from [left] to [right] along a longest common subsequence; removals come before additions in a block. */
function lineSteps(left: readonly string[], right: readonly string[]): Step[] {
  const rows = left.length;
  const columns = right.length;
  const longest: number[][] = Array.from({ length: rows + 1 }, () => new Array<number>(columns + 1).fill(0));
  for (let i = rows - 1; i >= 0; i--) {
    for (let j = columns - 1; j >= 0; j--) {
      const row = longest[i] as number[];
      const below = longest[i + 1] as number[];
      row[j] = left[i] === right[j] ? (below[j + 1] ?? 0) + 1 : Math.max(below[j] ?? 0, row[j + 1] ?? 0);
    }
  }
  const steps: Step[] = [];
  let i = 0;
  let j = 0;
  while (i < rows || j < columns) {
    if (i < rows && j < columns && left[i] === right[j]) {
      steps.push({ kind: 'same', left: i++, right: j++ });
    } else if (j >= columns || (i < rows && (longest[i + 1]?.[j] ?? 0) >= (longest[i]?.[j + 1] ?? 0))) {
      steps.push({ kind: 'removed', left: i++ });
    } else {
      steps.push({ kind: 'added', right: j++ });
    }
  }
  return steps;
}

/** [was] and [now] with the part between their common start and end marked, when both are there. */
function paired(was: SideCell | undefined, now: SideCell | undefined): [SideCell | undefined, SideCell | undefined] {
  if (was === undefined || now === undefined) {
    return [was, now];
  }
  const shorter = Math.min(was.text.length, now.text.length);
  let start = 0;
  while (start < shorter && was.text[start] === now.text[start]) {
    start++;
  }
  let tail = 0;
  while (tail < shorter - start && was.text[was.text.length - 1 - tail] === now.text[now.text.length - 1 - tail]) {
    tail++;
  }
  return [
    { ...was, mark: { start, end: was.text.length - tail } },
    { ...now, mark: { start, end: now.text.length - tail } },
  ];
}

function unifiedOf(cell: SideCell, side: 'original' | 'mutated'): UnifiedLine {
  return { kind: cell.kind, text: cell.text, [side]: cell.number, ...(cell.mark === undefined ? {} : { mark: cell.mark }) };
}

/** The lines of [snippet]: its line ends dropped, CRLF too, and no empty line after the last end. */
function linesOf(snippet: string): string[] {
  const lines = snippet.split(/\r?\n/);
  if (lines.length > 1 && lines[lines.length - 1] === '') {
    lines.pop();
  }
  return lines;
}
