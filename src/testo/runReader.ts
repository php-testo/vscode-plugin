import { parseServiceMessage, type ServiceMessage } from '../teamcity/serviceMessage';
import { normalizePath, parseLocationHint, type TestLocation } from './locationHint';

/** What happened in a Testo run, one step at a time, keyed by Testo's `nodeId`. */
export type RunEvent =
  | {
      readonly kind: 'started';
      readonly nodeId: string;
      readonly parentNodeId?: string;
      readonly name: string;
      /** A suite groups tests (a suite, a file, a class, a method with data sets); it gets no outcome of its own. */
      readonly isSuite: boolean;
      readonly location?: TestLocation;
    }
  | { readonly kind: 'passed'; readonly nodeId: string; readonly duration?: number }
  | {
      readonly kind: 'failed';
      readonly nodeId: string;
      readonly duration?: number;
      readonly message: string;
      readonly details?: string;
      readonly expected?: string;
      readonly actual?: string;
      readonly status: 'failed' | 'error' | 'aborted';
    }
  | { readonly kind: 'skipped'; readonly nodeId: string; readonly message?: string }
  | { readonly kind: 'output'; readonly nodeId: string; readonly text: string };

type FailedEvent = Extract<RunEvent, { kind: 'failed' }>;
type Verdict = { readonly kind: 'failed'; readonly event: Omit<FailedEvent, 'duration' | 'status'> } | { readonly kind: 'skipped'; readonly message?: string };

/**
 * Turns Testo's `--teamcity` output into {@link RunEvent}s. A test's outcome is reported once, when it finishes:
 * Testo sends `testFailed` or `testIgnored` first and its finer `status` only on `testFinished`.
 */
export class RunReader {
  private readonly verdicts = new Map<string, Verdict>();

  readLine(line: string): RunEvent[] {
    const message = parseServiceMessage(line);
    return message === undefined ? [] : this.read(message);
  }

  private read(message: ServiceMessage): RunEvent[] {
    const attributes = message.attributes;
    const nodeId = attributes['nodeId'];
    if (nodeId === undefined) {
      return [];
    }
    switch (message.name) {
      case 'testSuiteStarted':
      case 'testStarted':
        return [started(nodeId, attributes, message.name === 'testSuiteStarted')];
      case 'testStdOut':
      case 'testStdErr': {
        const text = attributes['out'];
        return text === undefined ? [] : [{ kind: 'output', nodeId, text }];
      }
      case 'testFailed':
        this.verdicts.set(nodeId, { kind: 'failed', event: failure(nodeId, attributes) });
        return [];
      case 'testIgnored':
        this.verdicts.set(nodeId, withOptional({ kind: 'skipped' as const }, 'message', attributes['message']));
        return [];
      case 'testFinished':
        return [this.finish(nodeId, attributes)];
      default:
        return [];
    }
  }

  private finish(nodeId: string, attributes: Readonly<Record<string, string>>): RunEvent {
    const verdict = this.verdicts.get(nodeId);
    this.verdicts.delete(nodeId);
    const duration = toNumber(attributes['duration']);
    const status = attributes['status']?.toLowerCase() ?? verdictStatus(verdict);
    switch (status) {
      case 'failed':
      case 'error':
      case 'aborted': {
        const failed = verdict?.kind === 'failed' ? verdict.event : { kind: 'failed' as const, nodeId, message: status };
        return withOptional({ ...failed, status }, 'duration', duration);
      }
      case 'skipped':
      case 'cancelled':
        return withOptional({ kind: 'skipped', nodeId }, 'message', verdict?.kind === 'skipped' ? verdict.message : undefined);
      default:
        return withOptional({ kind: 'passed', nodeId }, 'duration', duration);
    }
  }
}

function verdictStatus(verdict: Verdict | undefined): string {
  return verdict === undefined ? 'passed' : verdict.kind;
}

function started(nodeId: string, attributes: Readonly<Record<string, string>>, isSuite: boolean): RunEvent {
  const event = { kind: 'started' as const, nodeId, name: attributes['name'] ?? '', isSuite };
  const withParent = withOptional(event, 'parentNodeId', attributes['parentNodeId']);
  return withOptional(withParent, 'location', locationOf(attributes['locationHint']));
}

function failure(nodeId: string, attributes: Readonly<Record<string, string>>): Omit<FailedEvent, 'duration' | 'status'> {
  let event: Omit<FailedEvent, 'duration' | 'status'> = { kind: 'failed', nodeId, message: attributes['message'] ?? '' };
  for (const key of ['details', 'expected', 'actual'] as const) {
    const value = attributes[key];
    if (value !== undefined && value !== '') {
      event = { ...event, [key]: value };
    }
  }
  return event;
}

/** A `php_qn://` or `file://` address as a location. */
function locationOf(hint: string | undefined): TestLocation | undefined {
  if (hint?.startsWith('file://') === true) {
    return { path: normalizePath(hint.slice('file://'.length)) };
  }
  return hint === undefined ? undefined : parseLocationHint(hint);
}

function toNumber(value: string | undefined): number | undefined {
  const number = value === undefined ? NaN : Number(value);
  return Number.isFinite(number) ? number : undefined;
}

/** [target] with [key] set to [value], or without the key when [value] is undefined. */
function withOptional<T extends object, K extends string, V>(target: T, key: K, value: V | undefined): T & { [P in K]?: V } {
  return value === undefined ? target : { ...target, [key]: value };
}

/** The zero-based line of the first stack frame of [details] that lies in [path]; undefined when none does. */
export function failureLine(details: string, path: string): number | undefined {
  const file = normalizePath(path);
  for (const match of details.matchAll(/^#\d+ (.+)\((\d+)\): /gm)) {
    const [, framePath, line] = match;
    if (framePath !== undefined && line !== undefined && normalizePath(framePath) === file) {
      return Number(line) - 1;
    }
  }
  return undefined;
}
