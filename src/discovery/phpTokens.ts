/**
 * The tokens of PHP source that test discovery reads: names, variables and punctuation, each with its zero-based line.
 * Comments, strings, heredocs, numbers and text outside the PHP tags are dropped.
 */
export interface Token {
  readonly kind: 'name' | 'variable' | 'punct';
  /** A name keeps its backslashes (`\Testo\Test`); punctuation is one of `#[`, `::`, `->`, `?->` or one character. */
  readonly text: string;
  readonly line: number;
}

const NAME_START = /[A-Za-z_\\\u0080-\uffff]/;
const NAME_PART = /[\w\\\u0080-\uffff]/;
const MULTI_CHAR_PUNCT = ['?->', '#[', '::', '->'];

export function tokenize(source: string): Token[] {
  return new Tokenizer(source).run();
}

class Tokenizer {
  private position = 0;
  private line = 0;
  private readonly tokens: Token[] = [];

  constructor(private readonly source: string) {}

  run(): Token[] {
    this.skipInlineHtml();
    while (this.position < this.source.length) {
      this.step();
    }
    return this.tokens;
  }

  private step(): void {
    const char = this.source.charAt(this.position);
    const rest = this.source.startsWith.bind(this.source);
    if (char === '\n') {
      this.advance(1);
    } else if (/\s/.test(char)) {
      this.position++;
    } else if (rest('?>', this.position)) {
      this.advance(2);
      this.skipInlineHtml();
    } else if (rest('//', this.position) || (char === '#' && !rest('#[', this.position))) {
      this.skipLineComment();
    } else if (rest('/*', this.position)) {
      this.skipUntil('*/');
    } else if (char === "'" || char === '"' || char === '`') {
      this.skipQuoted(char);
    } else if (rest('<<<', this.position)) {
      this.skipHeredoc();
    } else if (char === '$' && NAME_START.test(this.source.charAt(this.position + 1))) {
      this.position++;
      this.push('variable', this.readName());
    } else if (NAME_START.test(char)) {
      this.push('name', this.readName());
    } else if (/\d/.test(char)) {
      this.readWhile(/[\w.]/);
    } else {
      this.readPunct();
    }
  }

  private push(kind: Token['kind'], text: string): void {
    this.tokens.push({ kind, text, line: this.line });
  }

  /** Moves past [count] characters, counting the line breaks among them. */
  private advance(count: number): void {
    const end = Math.min(this.position + count, this.source.length);
    for (; this.position < end; this.position++) {
      if (this.source.charAt(this.position) === '\n') {
        this.line++;
      }
    }
  }

  private skipInlineHtml(): void {
    const open = this.source.indexOf('<?', this.position);
    if (open < 0) {
      this.advance(this.source.length - this.position);
      return;
    }
    this.advance(open - this.position);
    const tag = /^<\?(php|=)?/i.exec(this.source.slice(this.position, this.position + 5));
    this.advance(tag?.[0].length ?? 2);
  }

  private skipLineComment(): void {
    while (this.position < this.source.length && this.source.charAt(this.position) !== '\n') {
      if (this.source.startsWith('?>', this.position)) {
        return;
      }
      this.position++;
    }
  }

  private skipUntil(terminator: string): void {
    const end = this.source.indexOf(terminator, this.position + terminator.length);
    this.advance((end < 0 ? this.source.length : end + terminator.length) - this.position);
  }

  private skipQuoted(quote: string): void {
    this.position++;
    while (this.position < this.source.length) {
      const char = this.source.charAt(this.position);
      if (char === '\\') {
        this.advance(2);
      } else if (char === quote) {
        this.position++;
        return;
      } else {
        this.advance(1);
      }
    }
  }

  private skipHeredoc(): void {
    const header = /^<<<[ \t]*(["']?)([A-Za-z_]\w*)\1/.exec(this.source.slice(this.position));
    if (header?.[2] === undefined) {
      this.advance(3);
      return;
    }
    this.advance(header[0].length);
    const closing = new RegExp(`\\n[ \\t]*${header[2]}(?![A-Za-z0-9_\\u0080-\\uffff])`, 'g');
    closing.lastIndex = this.position;
    const match = closing.exec(this.source);
    this.advance((match ? match.index + match[0].length : this.source.length) - this.position);
  }

  private readName(): string {
    return this.readWhile(NAME_PART);
  }

  private readWhile(pattern: RegExp): string {
    const begin = this.position;
    while (this.position < this.source.length && pattern.test(this.source.charAt(this.position))) {
      this.position++;
    }
    return this.source.slice(begin, this.position);
  }

  private readPunct(): void {
    const multi = MULTI_CHAR_PUNCT.find((punct) => this.source.startsWith(punct, this.position));
    const text = multi ?? this.source.charAt(this.position);
    this.push('punct', text);
    this.position += text.length;
  }
}
