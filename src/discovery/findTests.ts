import { tokenize, type Token } from './phpTokens';
import { isTestMethod, isTestFunction, isTestClass, type Declaration } from './testoRules';

/** A declaration found in a file, with zero-based lines of its name and of the end of its body. */
export interface FoundDeclaration {
  readonly name: string;
  readonly line: number;
  readonly endLine: number;
}

export interface FoundClass extends FoundDeclaration {
  /** Fully qualified, with the leading backslash. */
  readonly fqn: string;
  readonly methods: readonly FoundDeclaration[];
}

export interface FoundFunction extends FoundDeclaration {
  /** Fully qualified, with the leading backslash. */
  readonly fqn: string;
}

/** The Testo tests one PHP file declares, in source order. */
export interface FoundTests {
  readonly classes: readonly FoundClass[];
  readonly functions: readonly FoundFunction[];
}

const MODIFIERS = new Set(['abstract', 'final', 'readonly', 'public', 'protected', 'private', 'static', 'var']);
const NOT_A_DECLARATION_AFTER = new Set(['::', '->', '?->', 'new']);
const SKIPPED_TYPES = new Set(['interface', 'trait', 'enum']);

/**
 * Finds the Testo tests of a PHP file by reading its declarations, the way the IDEA plugin tells them apart, without
 * loading other files: a class is never followed to its parents.
 */
export function findTests(source: string): FoundTests {
  return new DeclarationReader(tokenize(source)).read();
}

class DeclarationReader {
  private index = 0;
  private namespace = '';
  private imports = new Map<string, string>();
  private namespaceBlockOpen = false;
  private attributes: string[] = [];
  private modifiers = new Set<string>();
  private readonly classes: FoundClass[] = [];
  private readonly functions: FoundFunction[] = [];

  constructor(private readonly tokens: readonly Token[]) {}

  read(): FoundTests {
    while (this.index < this.tokens.length) {
      this.readFileScope(this.next());
    }
    return { classes: this.classes, functions: this.functions };
  }

  private readFileScope(token: Token): void {
    if (this.collectsPrefix(token)) {
      return;
    }
    const declaration = token.kind === 'name' && !this.followsMemberAccess() ? token.text.toLowerCase() : '';
    if (declaration === 'namespace') {
      this.readNamespace();
    } else if (declaration === 'use') {
      this.readImports();
    } else if (declaration === 'class') {
      this.readClass();
    } else if (SKIPPED_TYPES.has(declaration) && this.peek()?.kind === 'name') {
      this.skipPast('{', true);
    } else if (declaration === 'function') {
      this.readFunction();
    } else if (token.text === '{') {
      this.skipBlockRest();
    } else if (token.text === '}' && this.namespaceBlockOpen) {
      this.enterNamespace('');
      this.namespaceBlockOpen = false;
    }
    this.clearPrefix();
  }

  /** Reads an attribute group or a modifier into what the next declaration gets; true when [token] was one. */
  private collectsPrefix(token: Token): boolean {
    if (token.text === '#[') {
      this.attributes.push(...this.readAttributeGroup());
      return true;
    }
    if (token.kind === 'name' && MODIFIERS.has(token.text.toLowerCase())) {
      this.modifiers.add(token.text.toLowerCase());
      return true;
    }
    return false;
  }

  private clearPrefix(): void {
    this.attributes = [];
    this.modifiers = new Set();
  }

  private readNamespace(): void {
    const name = this.peek()?.kind === 'name' ? this.next().text : '';
    this.enterNamespace(name);
    if (this.peek()?.text === '{') {
      this.next();
      this.namespaceBlockOpen = true;
    }
  }

  private enterNamespace(name: string): void {
    this.namespace = name.replace(/^\\/, '');
    this.imports = new Map();
  }

  private readImports(): void {
    const kind = this.peek()?.text.toLowerCase();
    if (kind === 'function' || kind === 'const') {
      this.skipPast(';', false);
      return;
    }
    let prefix = '';
    while (this.index < this.tokens.length) {
      const token = this.next();
      if (token.text === ';') {
        return;
      } else if (token.text === '{') {
        prefix = this.previousName();
      } else if (token.text === '}') {
        prefix = '';
      } else if (token.kind === 'name' && token.text.toLowerCase() !== 'as') {
        this.readImport(prefix + token.text);
      }
    }
  }

  private readImport(name: string): void {
    if (name.endsWith('\\')) {
      return;
    }
    const fqn = '\\' + name.replace(/^\\/, '');
    let alias = fqn.slice(fqn.lastIndexOf('\\') + 1);
    if (this.peek()?.text.toLowerCase() === 'as') {
      this.next();
      alias = this.next().text;
    }
    this.imports.set(alias.toLowerCase(), fqn);
  }

  private previousName(): string {
    const previous = this.tokens[this.index - 2];
    return previous?.kind === 'name' ? previous.text.replace(/^\\/, '') : '';
  }

  /** The attribute names of one `#[…]` group, resolved; the `#[` already read. */
  private readAttributeGroup(): string[] {
    const names: string[] = [];
    let expectName = true;
    while (this.index < this.tokens.length) {
      const token = this.next();
      if (token.text === ']') {
        break;
      } else if (token.text === '(' || token.text === '[') {
        this.skipBalanced(token.text);
      } else if (token.text === ',') {
        expectName = true;
      } else if (expectName && token.kind === 'name') {
        names.push(this.resolve(token.text));
        expectName = false;
      }
    }
    return names;
  }

  private readClass(): void {
    const header: Declaration = { attributes: this.attributes, modifiers: this.modifiers };
    const nameToken = this.peek();
    if (nameToken?.kind !== 'name') {
      return;
    }
    this.next();
    this.skipPast('{', false);
    this.clearPrefix();
    const methods = this.readClassBody();
    const fqn = this.qualify(nameToken.text);
    const endLine = this.tokens[this.index - 1]?.line ?? nameToken.line;
    const tests = methods.filter((method) => isTestMethod(method, header)).map((method) => method.found);
    if (isTestClass(header, tests.length)) {
      this.classes.push({ name: nameToken.text, fqn, line: nameToken.line, endLine, methods: tests });
    }
  }

  /** The methods of a class body, its `{` already read; stops past the closing `}`. */
  private readClassBody(): (Declaration & { found: FoundDeclaration })[] {
    const methods: (Declaration & { found: FoundDeclaration })[] = [];
    while (this.index < this.tokens.length) {
      const token = this.next();
      if (this.collectsPrefix(token)) {
        continue;
      }
      if (token.text === '}') {
        break;
      }
      if (token.kind === 'name' && token.text.toLowerCase() === 'function') {
        const header = { attributes: this.attributes, modifiers: this.modifiers };
        const found = this.readFunctionDeclaration();
        if (found !== undefined) {
          methods.push({ ...header, found });
        }
      } else if (token.text === '{' || token.text === '(' || token.text === '[') {
        this.skipBalanced(token.text);
      }
      this.clearPrefix();
    }
    return methods;
  }

  private readFunction(): void {
    const header: Declaration = { attributes: this.attributes, modifiers: this.modifiers };
    const found = this.readFunctionDeclaration();
    if (found !== undefined && isTestFunction(header)) {
      this.functions.push({ ...found, fqn: this.qualify(found.name) });
    }
  }

  /** A named function after its `function` keyword, its body skipped; undefined for a closure. */
  private readFunctionDeclaration(): FoundDeclaration | undefined {
    if (this.peek()?.text === '&') {
      this.next();
    }
    const nameToken = this.peek();
    if (nameToken?.kind !== 'name') {
      return undefined;
    }
    this.next();
    this.skipPast('(', false);
    this.skipBalanced('(');
    while (this.index < this.tokens.length) {
      const token = this.next();
      if (token.text === ';') {
        break;
      }
      if (token.text === '{') {
        this.skipBlockRest();
        break;
      }
    }
    const endLine = this.tokens[this.index - 1]?.line ?? nameToken.line;
    return { name: nameToken.text, line: nameToken.line, endLine };
  }

  private followsMemberAccess(): boolean {
    const previous = this.tokens[this.index - 2];
    return previous !== undefined && NOT_A_DECLARATION_AFTER.has(previous.text.toLowerCase());
  }

  private resolve(name: string): string {
    if (name.startsWith('\\')) {
      return name;
    }
    if (name.toLowerCase().startsWith('namespace\\')) {
      return this.qualify(name.slice('namespace\\'.length));
    }
    const separator = name.indexOf('\\');
    const head = separator < 0 ? name : name.slice(0, separator);
    const imported = this.imports.get(head.toLowerCase());
    if (imported !== undefined) {
      return imported + (separator < 0 ? '' : name.slice(separator));
    }
    return this.qualify(name);
  }

  private qualify(name: string): string {
    return this.namespace === '' ? `\\${name}` : `\\${this.namespace}\\${name}`;
  }

  /** Moves past the next [target] token, and past its block when [skipBlock] and it opens one. */
  private skipPast(target: string, skipBlock: boolean): void {
    while (this.index < this.tokens.length) {
      if (this.next().text === target) {
        if (skipBlock && target === '{') {
          this.skipBlockRest();
        }
        return;
      }
    }
  }

  private skipBlockRest(): void {
    this.skipBalanced('{');
  }

  /** Moves past the bracket that closes [open], which was already read. */
  private skipBalanced(open: string): void {
    const closers: string[] = [closerOf(open)];
    while (this.index < this.tokens.length && closers.length > 0) {
      const text = this.next().text;
      if (text === closers[closers.length - 1]) {
        closers.pop();
      } else if (text === '(' || text === '[' || text === '{' || text === '#[') {
        closers.push(closerOf(text));
      }
    }
  }

  private peek(): Token | undefined {
    return this.tokens[this.index];
  }

  private next(): Token {
    const token = this.tokens[this.index++];
    if (token === undefined) {
      throw new RangeError('read past the last token');
    }
    return token;
  }
}

function closerOf(open: string): string {
  return open === '(' ? ')' : open === '{' ? '}' : ']';
}
