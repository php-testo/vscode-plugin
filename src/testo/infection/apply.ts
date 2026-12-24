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

/** The context value of a mutant row: whether its file lets it be applied or reverted (criterion 20). */
export type MutantContext = 'testoMutant' | 'testoMutant.apply' | 'testoMutant.apply.ignored' | 'testoMutant.revert';

/** A file's text with what every mutant of it asks, worked out once: its line ends and where each line starts. */
export interface IndexedText {
  readonly text: string;
  readonly crlf: boolean;
  /** The offset the 1-based [line] starts at; undefined past the end. */
  lineStart(line: number): number | undefined;
}

/** [text] indexed for many lookups: the line starts are found once, the first time a line is asked for. */
export function indexText(text: string): IndexedText {
  let starts: number[] | undefined;
  return {
    text,
    crlf: text.includes('\r\n'),
    lineStart(line) {
      if (starts === undefined) {
        starts = [0];
        for (let next = text.indexOf('\n'); next >= 0; next = text.indexOf('\n', next + 1)) {
          starts.push(next + 1);
        }
      }
      return line >= 1 ? starts[line - 1] : undefined;
    },
  };
}

/** The offset the 1-based [line] of [text] starts at; undefined past the end. */
export function lineStartOf(text: string, line: number): number | undefined {
  if (line < 1) {
    return undefined;
  }
  let start = 0;
  for (let each = 1; each < line; each++) {
    const next = text.indexOf('\n', start);
    if (next < 0) {
      return undefined;
    }
    start = next + 1;
  }
  return start;
}

/** Where [snippet] sits in [text] when it starts at the 1-based [firstLine]; undefined when the text there differs. */
export function snippetRange(text: string, firstLine: number, snippet: string): TextSpan | undefined {
  return rangeAt(text, lineStartOf(text, firstLine), snippet);
}

function rangeAt(text: string, start: number | undefined, snippet: string): TextSpan | undefined {
  if (start === undefined || snippet === '') {
    return undefined;
  }
  // The text log closes every snippet line with a newline; the file's last line may have none.
  for (const candidate of [snippet, snippet.replace(/\r?\n$/, '')]) {
    const end = start + candidate.length;
    if (end <= text.length && text.startsWith(candidate, start)) {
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
export function mutantEdit(text: string | IndexedText, mutant: Mutant, direction: 'apply' | 'revert'): MutantEdit | undefined {
  const { original, mutated, firstLine } = mutant;
  if (original === undefined || mutated === undefined || original === mutated || firstLine === undefined) {
    return undefined;
  }
  const indexed = typeof text === 'string' ? indexText(text) : text;
  const eol = (snippet: string): string => (indexed.crlf ? snippet.replace(/\r?\n/g, '\r\n') : snippet);
  const found = eol(direction === 'apply' ? original : mutated);
  const wanted = eol(direction === 'apply' ? mutated : original);
  const range = rangeAt(indexed.text, indexed.lineStart(firstLine), found);
  if (range === undefined) {
    return undefined;
  }
  const replacement = range.end - range.start === found.length ? wanted : wanted.replace(/\r?\n$/, '');
  return { ...range, replacement, line: mutant.lines?.first ?? firstLine };
}

/** The context value of a mutant row from the [text] of its file (criterion 20). */
export function mutantContext(text: string | IndexedText | undefined, mutant: Mutant): MutantContext {
  if (text === undefined) {
    return 'testoMutant';
  }
  if (mutantEdit(text, mutant, 'apply') !== undefined) {
    return 'testoMutant.apply';
  }
  return mutantEdit(text, mutant, 'revert') === undefined ? 'testoMutant' : 'testoMutant.revert';
}

/**
 * The context value of each of [mutants], by node id, as one refresh of the view needs them (#508 review, blocking 2):
 * [textOf] is asked once per file, and not for a mutant whose code Infection has not given yet.
 */
export function mutantContexts(mutants: readonly Mutant[], textOf: (file: string) => string | undefined): Map<string, MutantContext> {
  const texts = new Map<string, IndexedText | undefined>();
  const contexts = new Map<string, MutantContext>();
  for (const mutant of mutants) {
    if (mutant.original === undefined || mutant.mutated === undefined) {
      contexts.set(mutant.nodeId, 'testoMutant');
      continue;
    }
    if (!texts.has(mutant.file)) {
      const text = textOf(mutant.file);
      texts.set(mutant.file, text === undefined ? undefined : indexText(text));
    }
    contexts.set(mutant.nodeId, mutantContext(texts.get(mutant.file), mutant));
  }
  return contexts;
}
