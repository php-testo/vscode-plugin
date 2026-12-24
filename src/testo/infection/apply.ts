import type { Mutant } from './model';

/** A span of a text by UTF-16 offsets, as a document gives them. */
export interface TextSpan {
  readonly start: number;
  readonly end: number;
}

/** The edit that writes a mutant into its file or takes it out again, and the 1-based line to reveal after it. */
export interface MutantEdit extends TextSpan {
  readonly replacement: string;
  readonly line: number;
}

/** Where [snippet] sits in [text] when it starts at the 1-based [firstLine]; undefined when the text there differs. */
export function snippetRange(text: string, firstLine: number, snippet: string): TextSpan | undefined {
  if (firstLine < 1 || snippet === '') {
    return undefined;
  }
  let start = 0;
  for (let line = 1; line < firstLine; line++) {
    const next = text.indexOf('\n', start);
    if (next < 0) {
      return undefined;
    }
    start = next + 1;
  }
  // The text log closes every snippet line with a newline; the file's last line may have none.
  for (const candidate of [snippet, snippet.replace(/\r?\n$/, '')]) {
    const end = start + candidate.length;
    if (end <= text.length && text.slice(start, end) === candidate) {
      return { start, end };
    }
  }
  return undefined;
}

/**
 * Applying [mutant] to [text] or reverting it (spec S9, criterion 20; `KI:TestoMutationApply.kt:18-79`): only where
 * the text reads the snippet to replace at the mutant's first line, so an edit since the run is refused rather than
 * written elsewhere. A file saved with CRLF keeps it.
 */
export function mutantEdit(text: string, mutant: Mutant, direction: 'apply' | 'revert'): MutantEdit | undefined {
  const { original, mutated, firstLine } = mutant;
  if (original === undefined || mutated === undefined || original === mutated || firstLine === undefined) {
    return undefined;
  }
  const eol = (snippet: string): string => (text.includes('\r\n') ? snippet.replace(/\r?\n/g, '\r\n') : snippet);
  const found = eol(direction === 'apply' ? original : mutated);
  const wanted = eol(direction === 'apply' ? mutated : original);
  const range = snippetRange(text, firstLine, found);
  if (range === undefined) {
    return undefined;
  }
  const replacement = range.end - range.start === found.length ? wanted : wanted.replace(/\r?\n$/, '');
  return { ...range, replacement, line: mutant.lines?.first ?? firstLine };
}

/** The context value of a mutant row: whether the saved [text] of its file lets it be applied or reverted (criterion 20). */
export function mutantContext(text: string | undefined, mutant: Mutant): 'testoMutant' | 'testoMutant.apply' | 'testoMutant.revert' {
  if (text === undefined) {
    return 'testoMutant';
  }
  if (mutantEdit(text, mutant, 'apply') !== undefined) {
    return 'testoMutant.apply';
  }
  return mutantEdit(text, mutant, 'revert') === undefined ? 'testoMutant' : 'testoMutant.revert';
}
