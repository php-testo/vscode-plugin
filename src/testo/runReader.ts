import { parseServiceMessage, type ServiceMessage } from '../teamcity/serviceMessage';
import { normalizePath, parseLocationHint, sameFile, type TestLocation } from './locationHint';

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
      /** Testo's `testType` (`test`, `inline`, `bench` …); a suite of the run has none. */
      readonly testType?: string;
      /** The PHPDoc summary of the test (`metainfo`). */
      readonly summary?: string;
    }
  | {
      readonly kind: 'passed';
      readonly nodeId: string;
      readonly duration?: number;
      /** The Testo status when it is finer than passed: `flaky` or `risky`. */
      readonly note?: string;
    }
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
  | { readonly kind: 'output'; readonly nodeId: string; readonly text: string }
  /** A problem of the run rather than of a test, such as no tests found; reported once per identity, or per description when it has none. */
  | { readonly kind: 'problem'; readonly description: string }
  /** The Testo that runs sends no node ids (before 0.10.39): the reader ignores the rest of its output. */
  | { readonly kind: 'tooOld'; readonly version?: string }
  /**
   * A report Testo will write (`testoReport`, sent when the session starts): its `format` (`html`, `junit` …), the
   * path, the name, and the path relative to Testo's working directory when it lies under it.
   */
  | {
      readonly kind: 'report';
      readonly format: string;
      readonly path: string;
      readonly name: string;
      readonly relativePath?: string;
    };

type FailedEvent = Extract<RunEvent, { kind: 'failed' }>;
type Verdict =
  | { readonly kind: 'failed'; readonly event: Omit<FailedEvent, 'duration' | 'status'> }
  | { readonly kind: 'skipped'; readonly message?: string };

/** The service messages that must carry a `nodeId`: one without it means a Testo older than 0.10.39. */
export const NODE_MESSAGES: ReadonlySet<string> = new Set([
  'testSuiteStarted',
  'testSuiteFinished',
  'testStarted',
  'testFinished',
  'testFailed',
  'testIgnored',
  'testStdOut',
  'testStdErr',
]);
const NOTED_STATUSES = new Set(['flaky', 'risky']);
// eslint-disable-next-line no-control-regex -- ANSI colour escapes are control characters by definition.
const ANSI_ESCAPE = /\u001b\[[0-9;]*m/g;

/**
 * Turns Testo's `--teamcity` output into {@link RunEvent}s. A test's outcome is reported once, when it finishes:
 * Testo sends `testFailed` or `testIgnored` first and its finer `status` only on `testFinished`.
 */
export class RunReader {
  private readonly verdicts = new Map<string, Verdict>();
  private readonly problems = new Set<string>();
  private stopped = false;
  /** The Testo version from the banner, once it was read. */
  version: string | undefined;

  /** [toHost] maps a file Testo names to the host, for a Testo that runs in a container (spec S10, criterion 15). */
  constructor(private readonly toHost: (file: string) => string = sameFile) {}

  readLine(line: string): RunEvent[] {
    if (this.stopped) {
      return [];
    }
    this.version ??= /\bTesto\s+v?(\d[\w.+-]*)/.exec(line.replace(ANSI_ESCAPE, ''))?.[1];
    const message = parseServiceMessage(line);
    return message === undefined ? [] : this.read(message);
  }

  private read(message: ServiceMessage): RunEvent[] {
    const attributes = message.attributes;
    if (message.name === 'buildProblem') {
      return this.problem(attributes);
    }
    if (message.name === 'testoReport') {
      return report(attributes);
    }
    const nodeId = attributes['nodeId'];
    if (nodeId === undefined) {
      return NODE_MESSAGES.has(message.name) ? this.stop() : [];
    }
    switch (message.name) {
      case 'testSuiteStarted':
      case 'testStarted':
        return [started(nodeId, attributes, message.name === 'testSuiteStarted', this.toHost)];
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

  private problem(attributes: Readonly<Record<string, string>>): RunEvent[] {
    const identity = attributes['identity'] ?? '';
    const description = attributes['description'] ?? '';
    const key = identity === '' ? `description:${description}` : `identity:${identity}`;
    if (this.problems.has(key)) {
      return [];
    }
    this.problems.add(key);
    return [{ kind: 'problem', description }];
  }

  private stop(): RunEvent[] {
    this.stopped = true;
    return [withOptional({ kind: 'tooOld' as const }, 'version', this.version)];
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
      default: {
        const passed = withOptional({ kind: 'passed' as const, nodeId }, 'duration', duration);
        return withOptional(passed, 'note', NOTED_STATUSES.has(status) ? status : undefined);
      }
    }
  }
}

function report(attributes: Readonly<Record<string, string>>): RunEvent[] {
  const path = attributes['path'];
  if (path === undefined || path === '') {
    return [];
  }
  const event = { kind: 'report' as const, format: attributes['format'] ?? '', path, name: attributes['name'] ?? 'Report' };
  return [withOptional(event, 'relativePath', nonEmpty(attributes['relativePath']))];
}

function verdictStatus(verdict: Verdict | undefined): string {
  return verdict === undefined ? 'passed' : verdict.kind;
}

function started(
  nodeId: string,
  attributes: Readonly<Record<string, string>>,
  isSuite: boolean,
  toHost: (file: string) => string,
): RunEvent {
  const event = { kind: 'started' as const, nodeId, name: attributes['name'] ?? '', isSuite };
  const withParent = withOptional(event, 'parentNodeId', attributes['parentNodeId']);
  const withLocation = withOptional(withParent, 'location', locationOf(attributes['locationHint'], toHost));
  const withType = withOptional(withLocation, 'testType', nonEmpty(attributes['testType']));
  return withOptional(withType, 'summary', attributes['metainfo']);
}

function nonEmpty(value: string | undefined): string | undefined {
  return value === '' ? undefined : value;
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

/** A `php_qn://` or `file://` address as a location, its file mapped by [toHost]. */
export function locationOf(hint: string | undefined, toHost: (file: string) => string = sameFile): TestLocation | undefined {
  if (hint?.startsWith('file://') === true) {
    return { path: normalizePath(toHost(hint.slice('file://'.length))) };
  }
  return hint === undefined ? undefined : parseLocationHint(hint, toHost);
}

function toNumber(value: string | undefined): number | undefined {
  const number = value === undefined ? NaN : Number(value);
  return Number.isFinite(number) ? number : undefined;
}

/** [target] with [key] set to [value], or without the key when [value] is undefined. */
function withOptional<T extends object, K extends string, V>(target: T, key: K, value: V | undefined): T & { [P in K]?: V } {
  return value === undefined ? target : { ...target, [key]: value };
}

/** One frame of a PHP stack trace: the call, and where it was made when that is a file. */
export interface StackFrame {
  readonly label: string;
  readonly path?: string;
  /** Zero-based. */
  readonly line?: number;
}

/** The `#N …` frames of a PHP stack trace in [details], in order, each file mapped by [toHost]. */
export function stackFrames(details: string, toHost: (file: string) => string = sameFile): StackFrame[] {
  const frames: StackFrame[] = [];
  for (const [, frame] of details.matchAll(/^#\d+ (.+)$/gm)) {
    const located = frame === undefined ? null : /^(.+)\((\d+)\): (.*)$/.exec(frame);
    if (located?.[1] !== undefined && located[2] !== undefined && located[3] !== undefined) {
      frames.push({ label: located[3], path: toHost(located[1]), line: Number(located[2]) - 1 });
    } else if (frame !== undefined) {
      frames.push({ label: frame.replace(/^\[internal function\]: /, '') });
    }
  }
  return frames;
}

/** The zero-based line of the first stack frame of [details] that lies in [path]; undefined when none does. */
export function failureLine(details: string, path: string, toHost: (file: string) => string = sameFile): number | undefined {
  const file = normalizePath(path);
  return stackFrames(details, toHost).find((frame) => frame.path !== undefined && normalizePath(frame.path) === file)?.line;
}
