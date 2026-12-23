import * as path from 'node:path';
import { Language, Parser } from 'web-tree-sitter';

/** Where the two WebAssembly files of the PHP parser lie. */
export interface ParserFiles {
  /** The directory of `web-tree-sitter.wasm`, the parser runtime. */
  readonly runtimeDirectory: string;
  /** `tree-sitter-php.wasm`, the PHP grammar (PHP with inline HTML around it). */
  readonly grammar: string;
}

let runtime: Promise<void> | undefined;

/** A tree-sitter parser for PHP. The runtime is set up once per process; each call loads the grammar anew. */
export async function loadPhpParser(files: ParserFiles): Promise<Parser> {
  runtime ??= Parser.init({ locateFile: (name: string) => path.join(files.runtimeDirectory, name) });
  await runtime;
  const parser = new Parser();
  parser.setLanguage(await Language.load(files.grammar));
  return parser;
}
