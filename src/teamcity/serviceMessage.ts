/** One `##teamcity[name key='value' …]` message, values unescaped. */
export interface ServiceMessage {
  readonly name: string;
  readonly attributes: Readonly<Record<string, string>>;
}

const PREFIX = '##teamcity[';

/** The escapes that stand for another character; any other `|c` is `c` itself. */
const ESCAPES: Readonly<Record<string, string>> = {
  n: '\n',
  r: '\r',
  x: '\u0085',
  l: '\u2028',
  p: '\u2029',
};

/**
 * Reads the service message in one line of Testo's `--teamcity` output.
 * Output may put a colour escape before the message, so it is searched anywhere in the line.
 * Returns undefined for a line with no complete message.
 */
export function parseServiceMessage(line: string): ServiceMessage | undefined {
  const start = line.indexOf(PREFIX);
  if (start < 0) {
    return undefined;
  }
  const reader = new Reader(line, start + PREFIX.length);
  const name = reader.word();
  if (name === '') {
    return undefined;
  }
  const attributes: Record<string, string> = {};
  for (;;) {
    reader.skipSpaces();
    if (reader.take(']')) {
      return { name, attributes };
    }
    const key = reader.word();
    if (key === '' || !reader.take("='")) {
      return undefined;
    }
    const value = reader.quotedValue();
    if (value === undefined) {
      return undefined;
    }
    attributes[key] = value;
  }
}

class Reader {
  constructor(
    private readonly text: string,
    private position: number,
  ) {}

  word(): string {
    const begin = this.position;
    while (this.position < this.text.length && /[\w.-]/.test(this.text.charAt(this.position))) {
      this.position++;
    }
    return this.text.slice(begin, this.position);
  }

  skipSpaces(): void {
    while (this.text.charAt(this.position) === ' ') {
      this.position++;
    }
  }

  take(expected: string): boolean {
    if (!this.text.startsWith(expected, this.position)) {
      return false;
    }
    this.position += expected.length;
    return true;
  }

  /** The value up to the closing quote, the opening one already read; undefined when it never closes. */
  quotedValue(): string | undefined {
    let value = '';
    while (this.position < this.text.length) {
      const char = this.text.charAt(this.position++);
      if (char === "'") {
        return value;
      }
      value += char === '|' ? this.escaped() : char;
    }
    return undefined;
  }

  private escaped(): string {
    const code = /^0x([0-9a-fA-F]{4})/.exec(this.text.slice(this.position));
    if (code?.[1] !== undefined) {
      this.position += code[0].length;
      return String.fromCharCode(parseInt(code[1], 16));
    }
    const next = this.text.charAt(this.position++);
    return ESCAPES[next] ?? next;
  }
}
