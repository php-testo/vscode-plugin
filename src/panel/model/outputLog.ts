import type { Chunk } from './cards';
import { parseChannel } from './channelFlags';

/** A message of the run: a {@link Chunk} that also says whether the Output tab shows it. */
export interface OutputChunk extends Chunk {
  /** The Output tab shows plain output and failures; channel messages go to their own tab and All. */
  readonly output: boolean;
  /** A run-level notice, such as a build problem: the All tab of every selection shows it. */
  readonly notice?: boolean;
}

/** The {@link Chunk.test} of a message that belongs to no test: the run's own. */
export const RUN_LEVEL = '';

/** The output messages of a run in arrival order, routed as testo-plugin's converter routes them. */
export class OutputLog {
  private readonly chunks: OutputChunk[] = [];
  /** The build problems shown so far, by identity, else by description. */
  private readonly problems = new Set<string>();

  /** `testStdOut` or `testStdErr` of node [test]. */
  std(test: string, attributes: Readonly<Record<string, string>>): void {
    const raw = attributes['channel'];
    const parsed = raw === undefined || raw === '' ? undefined : parseChannel(raw);
    const level = attributes['level'];
    this.chunks.push({
      test,
      text: attributes['out'] ?? '',
      ...(level === undefined ? {} : { level }),
      ...(parsed === undefined ? {} : { channel: parsed.name, flags: parsed.flags }),
      output: parsed === undefined,
    });
  }

  /** `testFailed` of node [test]: its message and details, as stderr (criterion 28). */
  failed(test: string, attributes: Readonly<Record<string, string>>): void {
    const message = attributes['message'] ?? '';
    const details = attributes['details'] ?? '';
    const text = (message.trim() === '' ? details : `${message}\n${details}`) + comparison(attributes);
    if (text.trim() !== '') {
      this.chunks.push({ test, text: `\n${text}\n`, level: 'stderr', output: true });
    }
  }

  /** A standalone `message` service message: Testo's fault outside any test, `ERROR` from its stderr channel. */
  standalone(attributes: Readonly<Record<string, string>>): void {
    const text = attributes['text'] ?? '';
    if (text !== '') {
      this.chunks.push({ test: RUN_LEVEL, text, ...(attributes['status'] === 'ERROR' ? { level: 'stderr' } : {}), output: true });
    }
  }

  /** `buildProblem`, once per identity or, with none, per description (criterion 38), as testo-plugin writes it. */
  buildProblem(attributes: Readonly<Record<string, string>>): void {
    const description = attributes['description'] ?? '';
    const identity = attributes['identity'] ?? '';
    const key = identity.trim() === '' ? description : identity;
    if ((description.trim() === '' && identity.trim() === '') || this.problems.has(key)) {
      return;
    }
    this.problems.add(key);
    const named = identity.trim() === '' ? '' : ` [${identity}]`;
    this.chunks.push({ test: RUN_LEVEL, text: `\n⚠ Build problem${named}: ${description}\n`, level: 'stderr', output: true, notice: true });
  }

  /** A line of the process that is no service message: Testo's banner, PHP's warnings (criterion 28). */
  processLine(line: string, isStderr: boolean): void {
    this.chunks.push({ test: RUN_LEVEL, text: `${line}\n`, ...(isStderr ? { level: 'stderr' } : {}), output: true });
  }

  /** Why a folder or a process could not run (criterion 7). */
  runError(text: string): void {
    this.chunks.push({ test: RUN_LEVEL, text: `${text}\n`, level: 'stderr', output: true });
  }

  snapshot(): OutputChunk[] {
    return [...this.chunks];
  }
}

/** The expected and actual values of a comparison failure, in the IntelliJ console form; empty for other failures. */
function comparison(attributes: Readonly<Record<string, string>>): string {
  const expected = attributes['expected'];
  const actual = attributes['actual'];
  return expected === undefined && actual === undefined ? '' : `\nExpected :${expected ?? ''}\nActual   :${actual ?? ''}`;
}
