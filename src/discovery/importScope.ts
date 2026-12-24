import type { Node, Parser } from 'web-tree-sitter';
import { classImports, type ClassImport } from './nameScope';

/** What a new class import at an offset of a PHP file has to respect (spec S8, criterion 5). */
export interface ImportScope {
  /** The class imports of the namespace by lower-case alias. */
  readonly imports: ReadonlyMap<string, ClassImport>;
  /** Lower-case short names of the classes, interfaces, traits and enums declared in the namespace. */
  readonly declared: ReadonlySet<string>;
  /**
   * Where a new `use` goes: after the last `use`, else after the namespace statement or `{`, else after the leading
   * `declare` statements and file docblock, else after `<?php`.
   */
  readonly insertAt: number;
  /** Whether [insertAt] follows a `use`; a new `use` then needs no blank line before it. */
  readonly afterUse: boolean;
}

const DECLARATIONS = new Set(['class_declaration', 'interface_declaration', 'trait_declaration', 'enum_declaration']);

/** The import scope of the namespace that holds [offset]. */
export function importScopeAt(source: string, parser: Parser, offset: number): ImportScope {
  const tree = parser.parse(source);
  if (tree === null) {
    return { imports: new Map(), declared: new Set(), insertAt: 0, afterUse: false };
  }
  try {
    return importScopeOf(tree.rootNode, offset);
  } finally {
    tree.delete();
  }
}

/** [importScopeAt] in a tree parsed already. */
export function importScopeOf(root: Node, offset: number): ImportScope {
  let insertAt = fileHeaderEnd(root);
  let statements = root.namedChildren;
  let afterUse = false;
  for (const child of root.namedChildren) {
    if (child.type !== 'namespace_definition') {
      continue;
    }
    const body = child.childForFieldName('body');
    if (body === null) {
      // `namespace A;`: the statements up to the next namespace statement belong to it.
      if (child.startIndex > offset) {
        break;
      }
      insertAt = child.endIndex;
      statements = root.namedChildren.filter((statement) => statement.startIndex > child.startIndex);
    } else if (offset >= body.startIndex && offset <= body.endIndex) {
      insertAt = body.startIndex + 1;
      statements = body.namedChildren;
      break;
    }
  }
  const imports = new Map<string, { fqn: string; alias: string }>();
  const declared = new Set<string>();
  for (const statement of statements) {
    if (statement.type === 'namespace_definition') {
      break;
    }
    if (statement.type === 'namespace_use_declaration') {
      for (const entry of classImports(statement)) {
        imports.set(entry.alias.toLowerCase(), entry);
      }
      insertAt = statement.endIndex;
      afterUse = true;
    } else if (DECLARATIONS.has(statement.type)) {
      const name = statement.childForFieldName('name')?.text;
      if (name !== undefined) {
        declared.add(name.toLowerCase());
      }
    }
  }
  return { imports, declared, insertAt, afterUse };
}

/**
 * The end of `<?php`, the `declare` statements after it and the comments among them: `declare(strict_types=1)` must
 * stay the first statement. A comment right above the next statement, with no blank line between, documents that
 * statement and stays with it.
 */
function fileHeaderEnd(root: Node): number {
  const children = root.namedChildren;
  const opening = children.findIndex((child) => child.type === 'php_tag');
  let end = children[opening]?.endIndex ?? 0;
  for (const [index, child] of children.entries()) {
    if (index <= opening) {
      continue;
    }
    if (child.type === 'comment' && !documentsNext(child, children[index + 1])) {
      end = child.endIndex;
    } else if (child.type === 'declare_statement') {
      end = child.endIndex;
    } else {
      break;
    }
  }
  return end;
}

/** Whether [comment] sits right above [next], a statement that is not a comment or `declare`. */
function documentsNext(comment: Node, next: Node | undefined): boolean {
  return next !== undefined && next.type !== 'comment' && next.type !== 'declare_statement' && next.startPosition.row - comment.endPosition.row <= 1;
}
