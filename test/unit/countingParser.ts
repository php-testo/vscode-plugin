import type { Parser } from 'web-tree-sitter';

/** [parser] with a count of its `parse` calls; the rest of the parser is reached through the prototype. */
export function countingParser(parser: Parser): { parser: Parser; parses: () => number } {
  let parses = 0;
  const counting: Parser = Object.create(parser) as Parser;
  counting.parse = (...args: Parameters<Parser['parse']>) => {
    parses += 1;
    return parser.parse(...args);
  };
  return { parser: counting, parses: () => parses };
}
