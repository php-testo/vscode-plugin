import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import type { ToolChild } from '../../../src/testo/infection/process';

/** An Infection process the test writes the output of and closes. */
export class FakeChild extends EventEmitter implements ToolChild {
  readonly stdout = new PassThrough();
  readonly stderr = new PassThrough();
  readonly pid = 7;

  close(code: number | null): void {
    this.stdout.end();
    this.stderr.end();
    setImmediate(() => this.emit('close', code));
  }
}

/** The value of `--<flag>=` in [args]. */
export function argument(args: readonly string[], flag: string): string | undefined {
  return args.find((each) => each.startsWith(`${flag}=`))?.slice(flag.length + 1);
}
