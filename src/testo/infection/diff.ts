import type { Mutant } from './model';

/** The two sides of a mutant's diff and the diff editor's title. */
export interface MutantDiff {
  readonly title: string;
  readonly original: string;
  readonly mutated: string;
}

/** The mutant's file as the editor has it now. */
export interface DiffSource {
  readonly fileName: string;
  /** The file's text; undefined when it cannot be read. */
  readonly text: string | undefined;
  /** Changed since the run (criterion 17). */
  readonly changed: boolean;
}

/**
 * The diff of [mutant] (spec S9, criterion 16, Q4): the whole file against the file with the snippet replaced while the
 * file is unchanged and holds the snippet at its line, so the line numbers are the file's; else the snippet alone, its
 * title naming the line it starts at, as a diff editor cannot start numbering there. Undefined before the code is known.
 */
export function mutantDiff(mutant: Mutant, source: DiffSource): MutantDiff | undefined {
  const { original, mutated } = mutant;
  if (original === undefined || mutated === undefined) {
    return undefined;
  }
  const title = `${mutant.mutator} · ${source.fileName}: Original ↔ Mutant`;
  const whole = source.changed || source.text === undefined ? undefined : replaced(source.text, original, mutated, mutant.firstLine);
  if (whole !== undefined) {
    return { title, original: source.text ?? '', mutated: whole };
  }
  const from = mutant.firstLine !== undefined && mutant.firstLine > 1 ? ` (from line ${String(mutant.firstLine)})` : '';
  return { title: `${title}${from}`, original, mutated };
}

/** [text] with the lines of [original] at 1-based [firstLine] replaced by [mutated]; undefined when they are not there. */
function replaced(text: string, original: string, mutated: string, firstLine: number | undefined): string | undefined {
  if (firstLine === undefined) {
    return undefined;
  }
  const eol = text.includes('\r\n') ? '\r\n' : '\n';
  const lines = text.split(/\r?\n/);
  const before = snippetLines(original);
  const at = firstLine - 1;
  if (at < 0 || before.some((line, index) => lines[at + index] !== line)) {
    return undefined;
  }
  lines.splice(at, before.length, ...snippetLines(mutated));
  return lines.join(eol);
}

/** The lines of a snippet, without the empty one after its last line end. */
function snippetLines(snippet: string): string[] {
  const lines = snippet.split(/\r?\n/);
  if (lines.length > 1 && lines[lines.length - 1] === '') {
    lines.pop();
  }
  return lines;
}
