import type { Chunk } from './cards';
import { parseChannel } from './channelFlags';

/** A message of the run: a {@link Chunk} that also says whether the Output tab shows it. */
export interface OutputChunk extends Chunk {
  /** The Output tab shows plain output and failures; channel messages go to their own tab and All. */
  readonly output: boolean;
}

/** The output messages of a run in arrival order, routed as testo-plugin's converter routes them. */
export class OutputLog {
  private readonly chunks: OutputChunk[] = [];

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
    const text = message.trim() === '' ? details : `${message}\n${details}`;
    if (text.trim() !== '') {
      this.chunks.push({ test, text: `\n${text}\n`, level: 'stderr', output: true });
    }
  }

  snapshot(): OutputChunk[] {
    return [...this.chunks];
  }
}
