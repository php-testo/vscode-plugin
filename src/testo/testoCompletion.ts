import type { Parser } from 'web-tree-sitter';
import { importScopeOf, type ImportScope } from '../discovery/importScope';
import { inTestBodyOf } from '../discovery/testoFile';
import type { DiscoveryRules } from '../discovery/testoRules';
import type { Insertion } from './generateTestMethod';
import { attributeImport, snippetItems } from './templates';

/** One Testo completion item at a caret: the snippet to insert and the `use` it needs, if any. */
export interface TestoCompletion {
  readonly label: string;
  readonly description: string;
  readonly snippet: string;
  readonly use?: Insertion;
}

/**
 * The items `test`, `data`, `bench` at [offset] of the file [path], or none outside a Testo class body (spec S8,
 * criteria 2–5). [rules] are those of the file's suite.
 */
export function testoCompletions(path: string, source: string, offset: number, parser: Parser, rules: DiscoveryRules = {}): TestoCompletion[] {
  const tree = parser.parse(source);
  if (tree === null) {
    return [];
  }
  try {
    if (!inTestBodyOf(path, tree.rootNode, offset, rules)) {
      return [];
    }
    return completionsIn(importScopeOf(tree.rootNode, offset));
  } finally {
    tree.delete();
  }
}

function completionsIn(scope: ImportScope): TestoCompletion[] {
  return snippetItems.map((item) => {
    const reference = item.attribute === undefined ? undefined : attributeImport(scope, item.attribute);
    return {
      label: item.label,
      description: item.description,
      snippet: item.body(reference?.name ?? ''),
      ...(reference?.insert === undefined ? {} : { use: reference.insert }),
    };
  });
}
