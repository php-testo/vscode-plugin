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
