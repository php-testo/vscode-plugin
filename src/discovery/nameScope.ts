import type { Node } from 'web-tree-sitter';

/** One class a `use` statement imports: its fully qualified name, with a leading backslash, and its alias as written. */
export interface ClassImport {
  readonly fqn: string;
  readonly alias: string;
}

/** The classes of `use A\B as C;` and `use A\{B, C};`; a function or constant import gives none. */
export function classImports(node: Node): ClassImport[] {
  if (isFunctionOrConstant(node)) {
    return [];
  }
  const group = node.childForFieldName('body');
  const prefix = group === null ? '' : (node.namedChildren.find((child) => child.type === 'namespace_name')?.text ?? '');
  const imports: ClassImport[] = [];
  for (const clause of (group ?? node).namedChildren) {
    const isClass = clause.type === 'namespace_use_clause' && !isFunctionOrConstant(clause);
    const name = isClass ? clause.firstNamedChild?.text.replace(/^\\/, '') : undefined;
    if (name !== undefined) {
      const fqn = '\\' + (prefix === '' ? '' : prefix.replace(/^\\/, '') + '\\') + name;
      imports.push({ fqn, alias: clause.childForFieldName('alias')?.text ?? fqn.slice(fqn.lastIndexOf('\\') + 1) });
    }
  }
  return imports;
}

/** `use function …` and `use const …`: the grammar puts the keyword on the statement or, for one name, on its clause. */
function isFunctionOrConstant(node: Node): boolean {
  return node.children.some((child) => child.type === 'function' || child.type === 'const');
}

/** The namespace a declaration is in and the class imports it sees. */
export class NameScope {
  private readonly imports = new Map<string, string>();
  private readonly namespace: string;

  constructor(namespace: string) {
    this.namespace = namespace.replace(/^\\/, '');
  }

  /** Reads `use A\B as C;` and `use A\{B, C};`; function and constant imports are left out. */
  addImports(node: Node): void {
    for (const { alias, fqn } of classImports(node)) {
      this.imports.set(alias.toLowerCase(), fqn);
    }
  }

  /** The fully qualified class a name node refers to. */
  resolve(name: Node): string {
    const text = name.text;
    if (text.startsWith('\\')) {
      return text;
    }
    if (name.type === 'relative_name') {
      return this.qualify(text.replace(/^namespace\\/i, ''));
    }
    const separator = text.indexOf('\\');
    const head = separator < 0 ? text : text.slice(0, separator);
    const imported = this.imports.get(head.toLowerCase());
    return imported === undefined ? this.qualify(text) : imported + (separator < 0 ? '' : text.slice(separator));
  }

  /** [name] declared in this namespace, with the leading backslash. */
  qualify(name: string): string {
    return this.namespace === '' ? `\\${name}` : `\\${this.namespace}\\${name}`;
  }
}
