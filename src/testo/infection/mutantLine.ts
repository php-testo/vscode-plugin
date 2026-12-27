import type { Mutant } from './model';

const NEWLINE = 0x0a;

/**
 * The 0-based line of [mutant] in its local file [content] (spec S9, criterion 13): the text log's first replaced line,
 * else the line ends before its UTF-8 byte offset; undefined when neither is known or the offset lies past the end.
 */
export function mutantLine(mutant: Mutant, content: Buffer | undefined): number | undefined {
  if (mutant.lines !== undefined) {
    return mutant.lines.first - 1;
  }
  if (mutant.start === undefined || content === undefined || mutant.start > content.length) {
    return undefined;
  }
  let line = 0;
  for (let index = content.indexOf(NEWLINE); index >= 0 && index < mutant.start; index = content.indexOf(NEWLINE, index + 1)) {
    line++;
  }
  return line;
}

/**
 * The 0-based column of [mutant]'s UTF-8 byte offset on [line] of its file [content] as saved at the run, in UTF-16
 * units (spec S18, criterion 9); 0 when the offset is unknown or lies on another line.
 */
export function mutantColumn(mutant: Mutant, content: Buffer | undefined, line: number): number {
  if (mutant.start === undefined || content === undefined) {
    return 0;
  }
  let lineStart = 0;
  for (let index = 0; index < line; index++) {
    const end = content.indexOf(NEWLINE, lineStart);
    if (end < 0) {
      return 0;
    }
    lineStart = end + 1;
  }
  const lineEnd = content.indexOf(NEWLINE, lineStart);
  if (mutant.start < lineStart || mutant.start > (lineEnd < 0 ? content.length : lineEnd)) {
    return 0;
  }
  return content.subarray(lineStart, mutant.start).toString('utf8').length;
}
