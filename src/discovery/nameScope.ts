import type { Node } from 'web-tree-sitter';

/** The namespace a declaration is in and the class imports it sees. */
export class NameScope {
  private readonly imports = new Map<string, string>();
  private readonly namespace: string;

  constructor(namespace: string) {
    this.namespace = namespace.replace(/^\\/, '');
  }

  /** Reads `use A\B as C;` and `use A\{B, C};`; function and constant imports are left out. */
  addImports(node: Node): void {
    if (node.children.some((child) => child.type === 'function' || child.type === 'const')) {
      return;
    }
    const group = node.childForFieldName('body');
    const prefix = group === null ? '' : (node.namedChildren.find((child) => child.type === 'namespace_name')?.text ?? '');
    for (const clause of (group ?? node).namedChildren) {
      if (clause.type === 'namespace_use_clause') {
        this.addImport(clause, prefix);
      }
    }
  }

  private addImport(clause: Node, prefix: string): void {
    const name = clause.firstNamedChild?.text.replace(/^\\/, '');
    if (name === undefined) {
      return;
    }
    const fqn = '\\' + (prefix === '' ? '' : prefix.replace(/^\\/, '') + '\\') + name;
    const alias = clause.childForFieldName('alias')?.text ?? fqn.slice(fqn.lastIndexOf('\\') + 1);
    this.imports.set(alias.toLowerCase(), fqn);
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
