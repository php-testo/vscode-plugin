import { parseServiceMessage } from '../../teamcity/serviceMessage';
import { parseInfectionLocation, statusFromMessage, type Mutant, type MutatedFile, type MutationRun } from './model';

/** What else a stream does besides filling its run. */
export interface StreamOptions {
  /** Each complete line as read: what the archive keeps in `stream.log`. */
  readonly onLine?: (line: string) => void;
  /** Each file as first announced: a live run fingerprints it there. */
  readonly onFile?: (file: MutatedFile) => void;
  /** Called after a message changed the run. */
  readonly onChange?: () => void;
  /** A rerun's stream adds nothing and updates the run's own mutants, found by their hash. */
  readonly rerun?: boolean;
}

/**
 * Reads `infection --teamcity` into a {@link MutationRun} (spec S9, criterion 10; `KI:TestoMutationStream.kt`). Output
 * arrives in chunks, cut into lines here per stream. A mutant's `testStdOut` has a name but no `nodeId`, so mutants are
 * also found by name.
 */
export class MutationStream {
  private readonly files = new Map<string, MutatedFile>();
  private readonly byId = new Map<string, Mutant>();
  private readonly byName = new Map<string, Mutant>();
  private readonly pending = { stdout: '', stderr: '' };

  constructor(
    private readonly run: MutationRun,
    private readonly options: StreamOptions = {},
  ) {}

  feed(text: string, from: 'stdout' | 'stderr'): void {
    let buffer = this.pending[from] + text;
    for (let end = buffer.indexOf('\n'); end >= 0; end = buffer.indexOf('\n')) {
      this.line(buffer.slice(0, end).replace(/\r$/, ''));
      buffer = buffer.slice(end + 1);
    }
    this.pending[from] = buffer;
  }

  /** Reads what is left of each stream once the process has exited. */
  flush(): void {
    for (const from of ['stdout', 'stderr'] as const) {
      if (this.pending[from] !== '') {
        this.line(this.pending[from]);
      }
      this.pending[from] = '';
    }
  }

  private line(line: string): void {
    this.options.onLine?.(line);
    const trimmed = line.trim();
    const message = trimmed.startsWith('##teamcity[') ? parseServiceMessage(trimmed) : undefined;
    if (message === undefined) {
      this.run.appendLog(line);
      return;
    }
    if (this.handle(message.name, message.attributes)) {
      this.options.onChange?.();
    }
  }

  private handle(name: string, attributes: Readonly<Record<string, string>>): boolean {
    const title = attributes['name'] ?? '';
    const rerun = this.options.rerun === true;
    switch (name) {
      case 'testCount': {
        const count = Number.parseInt(attributes['count'] ?? '', 10);
        if (rerun || Number.isNaN(count)) {
          return false;
        }
        this.run.expected = count;
        return true;
      }
      case 'testSuiteStarted': {
        const nodeId = attributes['nodeId'];
        if (rerun || nodeId === undefined) {
          return false;
        }
        this.file(nodeId, title, attributes['locationHint']);
        return true;
      }
      case 'testStarted':
        return rerun ? this.restarted(attributes, title) : this.started(attributes, title);
      default:
        return this.result(name, attributes, title);
    }
  }

  private result(name: string, attributes: Readonly<Record<string, string>>, title: string): boolean {
    const mutant = this.mutant(attributes, title);
    if (mutant === undefined) {
      return false;
    }
    const fromMessage = statusFromMessage(attributes['message'] ?? '');
    switch (name) {
      case 'testStdOut': {
        const status = statusFromMessage(attributes['out'] ?? '');
        if (status !== undefined) {
          mutant.status = status;
        }
        return true;
      }
      case 'testFailed':
        mutant.status = fromMessage ?? 'escaped';
        setSnippet(mutant, attributes['actual'], attributes['expected']);
        break;
      case 'testIgnored':
        mutant.status = fromMessage ?? 'skipped';
        break;
      case 'testFinished':
        mutant.status ??= fromMessage ?? 'killed';
        break;
      default:
        return false;
    }
    const duration = Number.parseInt(attributes['duration'] ?? '', 10);
    if (Number.isNaN(duration)) {
      delete mutant.durationMs;
    } else {
      mutant.durationMs = duration;
    }
    mutant.finished = true;
    return true;
  }

  private file(nodeId: string, name: string, hint: string | undefined): MutatedFile {
    const known = this.files.get(nodeId);
    if (known !== undefined) {
      return known;
    }
    const path = (hint === undefined ? undefined : parseInfectionLocation(hint)?.file) ?? name;
    const file: MutatedFile = { nodeId, name: name === '' ? path : name, path, mutants: [] };
    this.files.set(nodeId, file);
    this.run.files.push(file);
    this.options.onFile?.(file);
    return file;
  }

  private started(attributes: Readonly<Record<string, string>>, title: string): boolean {
    const nodeId = attributes['nodeId'];
    if (nodeId === undefined) {
      return false;
    }
    const hint = attributes['locationHint'];
    const location = hint === undefined ? undefined : parseInfectionLocation(hint);
    const parent = attributes['parentNodeId'];
    const file = (parent === undefined ? undefined : this.files.get(parent)) ?? this.file(parent ?? location?.file ?? nodeId, location?.file ?? '', hint);
    const mutatorClass = (title.includes(' (') ? title.slice(0, title.indexOf(' (')) : title).trim();
    const mutant: Mutant = {
      nodeId,
      file: file.path,
      mutatorClass,
      mutator: mutatorClass.slice(mutatorClass.lastIndexOf('\\') + 1),
      hash: hashOf(title),
      ...(location?.start === undefined ? {} : { start: location.start }),
      ...(location?.end === undefined ? {} : { end: location.end }),
      finished: false,
    };
    this.byId.set(nodeId, mutant);
    this.byName.set(title, mutant);
    file.mutants.push(mutant);
    return true;
  }

  /** A mutant of a rerun: read back from the archive it is reset here; a live rerun reset it before starting. */
  private restarted(attributes: Readonly<Record<string, string>>, title: string): boolean {
    const hash = hashOf(title);
    const mutant = this.run.mutants.find((each) => each.hash === hash);
    if (mutant === undefined) {
      return false;
    }
    if (mutant.finished) {
      if (mutant.status === undefined) {
        delete mutant.previousStatus;
      } else {
        mutant.previousStatus = mutant.status;
      }
      delete mutant.status;
      mutant.finished = false;
    }
    const nodeId = attributes['nodeId'];
    if (nodeId !== undefined) {
      this.byId.set(nodeId, mutant);
    }
    this.byName.set(title, mutant);
    return true;
  }

  private mutant(attributes: Readonly<Record<string, string>>, title: string): Mutant | undefined {
    const nodeId = attributes['nodeId'];
    return (nodeId === undefined ? undefined : this.byId.get(nodeId)) ?? this.byName.get(title);
  }
}

function setSnippet(mutant: Mutant, original: string | undefined, mutated: string | undefined): void {
  if (original !== undefined) {
    mutant.original = original;
  }
  if (mutated !== undefined) {
    mutant.mutated = mutated;
  }
}

/** The hash in `Infection\Mutator\X (<hash>)`. */
function hashOf(title: string): string {
  const open = title.indexOf(' (');
  return open < 0 ? '' : title.slice(open + 2).replace(/\)$/, '');
}
