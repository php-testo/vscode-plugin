/** Infection's `DetectionStatus` (`KI:TestoMutationModel.kt:14-24`). */
export type MutantStatus =
  | 'killed'
  | 'killedBySa'
  | 'escaped'
  | 'timedOut'
  | 'error'
  | 'syntaxError'
  | 'notCovered'
  | 'skipped'
  | 'ignored';

/** Each status by the value Infection's TeamCity logger prints after `Mutation result:`. */
const WIRE_NAMES: Readonly<Record<string, MutantStatus>> = {
  'killed by tests': 'killed',
  'killed by SA': 'killedBySa',
  escaped: 'escaped',
  'timed out': 'timedOut',
  error: 'error',
  'syntax error': 'syntaxError',
  'not covered': 'notCovered',
  skipped: 'skipped',
  ignored: 'ignored',
};

/** The statuses Infection's MSI counts as a win for the tests. */
const DEFEATED: ReadonlySet<MutantStatus> = new Set(['killed', 'killedBySa', 'timedOut', 'error', 'syntaxError']);

/** The statuses left out of the MSI's denominator. */
const EXCLUDED: ReadonlySet<MutantStatus> = new Set(['skipped', 'ignored']);

const RESULT_PREFIX = 'Mutation result:';

/** The status a `Mutation result: …` line names anywhere in [text]. */
export function statusFromMessage(text: string): MutantStatus | undefined {
  const line = text
    .split('\n')
    .map((each) => each.trim())
    .find((each) => each.startsWith(RESULT_PREFIX));
  return line === undefined ? undefined : WIRE_NAMES[line.slice(RESULT_PREFIX.length).trim()];
}

/** A source file Infection mutates; [path] is as the interpreter names it. */
export interface MutatedFile {
  readonly nodeId: string;
  readonly name: string;
  readonly path: string;
  readonly mutants: Mutant[];
}

/** One mutant, filled in as the stream, the text log and reruns tell about it. */
export interface Mutant {
  readonly nodeId: string;
  /** The path of its file as the interpreter names it. */
  readonly file: string;
  /** `Infection\Mutator\Boolean\FalseValue`. */
  readonly mutatorClass: string;
  /** The short mutator name, `FalseValue`. */
  readonly mutator: string;
  readonly hash: string;
  /** UTF-8 byte offsets of the mutated code in the file. */
  readonly start?: number;
  readonly end?: number;
  status?: MutantStatus;
  finished: boolean;
  /** The original and the mutated snippet with context lines. */
  original?: string;
  mutated?: string;
  /** The file's 1-based line [original] and [mutated] start at; known once the text log is read. */
  firstLine?: number;
  /** The lines the mutation replaced: the first, 1-based, and how many. */
  lines?: { readonly first: number; readonly count: number };
  durationMs?: number;
  /** What the test run against this mutant printed. */
  output?: string;
  /** The status before its latest rerun; undefined when never rerun. */
  previousStatus?: MutantStatus;
}

/** Sets [mutant] back to unjudged before a rerun, its status kept as the one before the rerun. */
export function restartMutant(mutant: Mutant): void {
  if (mutant.status === undefined) {
    delete mutant.previousStatus;
  } else {
    mutant.previousStatus = mutant.status;
  }
  delete mutant.status;
  mutant.finished = false;
}

/** Infection's metrics over some statuses (`KI:TestoMutationModel.kt:107-120`): percentages floored, undefined before anything counts. */
export interface MutationScore {
  readonly counts: Readonly<Partial<Record<MutantStatus, number>>>;
  readonly defeated: number;
  readonly considered: number;
  readonly escaped: number;
  readonly msi: number | undefined;
  readonly coveredMsi: number | undefined;
}

export function mutationScore(statuses: Iterable<MutantStatus>): MutationScore {
  const counts: Partial<Record<MutantStatus, number>> = {};
  for (const status of statuses) {
    counts[status] = (counts[status] ?? 0) + 1;
  }
  const sum = (keep: (status: MutantStatus) => boolean): number =>
    Object.entries(counts).reduce((total, [status, count]) => (keep(status as MutantStatus) ? total + count : total), 0);
  const defeated = sum((status) => DEFEATED.has(status));
  const considered = sum((status) => !EXCLUDED.has(status));
  const covered = considered - (counts.notCovered ?? 0);
  const percent = (whole: number): number | undefined => (whole <= 0 ? undefined : Math.floor((defeated * 100) / whole));
  return { counts, defeated, considered, escaped: counts.escaped ?? 0, msi: percent(considered), coveredMsi: percent(covered) };
}

/** One Infection process and what its stream has told so far. */
export class MutationRun {
  readonly files: MutatedFile[] = [];
  /** The mutants Infection announced with `testCount`. */
  expected = 0;
  private readonly logLines: string[] = [];

  get mutants(): Mutant[] {
    return this.files.flatMap((file) => file.mutants);
  }

  score(): MutationScore {
    return mutationScore(this.mutants.flatMap((mutant) => (mutant.status === undefined ? [] : [mutant.status])));
  }

  finishedCount(): number {
    return this.mutants.filter((mutant) => mutant.finished).length;
  }

  /** Everything that is not a service message: Infection's banner, summary, and any error it dies with. */
  log(): string {
    return this.logLines.map((line) => `${line}\n`).join('');
  }

  appendLog(line: string): void {
    this.logLines.push(line);
  }
}

/** A mutant location: `infection://<file>::<start>-<end>` (byte offsets) or `file://<file>`. */
export interface InfectionLocation {
  readonly file: string;
  readonly start?: number;
  readonly end?: number;
}

export function parseInfectionLocation(hint: string): InfectionLocation | undefined {
  const separator = hint.indexOf('://');
  if (separator < 0) {
    return undefined;
  }
  const protocol = hint.slice(0, separator);
  const rest = hint.slice(separator + 3);
  if (protocol === 'file') {
    return rest === '' ? undefined : { file: rest };
  }
  const range = rest.lastIndexOf('::');
  if (protocol !== 'infection' || range <= 0) {
    return undefined;
  }
  const [start, end] = rest.slice(range + 2).split('-').map((part) => (/^\d+$/.test(part) ? Number(part) : undefined));
  return { file: rest.slice(0, range), ...(start === undefined ? {} : { start }), ...(end === undefined ? {} : { end }) };
}

/** One mutant of the text log, by hash (see `textLog.ts`). */
export interface TextLogEntry {
  readonly original: string;
  readonly mutated: string;
  readonly output: string;
  readonly firstLine?: number;
  readonly line?: number;
  readonly span: number;
}

/**
 * Gives every mutant of [run] the code, lines and test output of its text log entry, over the stream's own snippet of
 * an escaped mutant too: the line numbers are counted on the log's diff (`KI:TestoMutationArchive.kt:347-360`).
 */
export function applyTextLog(run: MutationRun, entries: ReadonlyMap<string, TextLogEntry>): void {
  for (const mutant of run.mutants) {
    const entry = entries.get(mutant.hash);
    if (entry === undefined) {
      continue;
    }
    mutant.original = entry.original;
    mutant.mutated = entry.mutated;
    mutant.output = entry.output;
    if (entry.firstLine !== undefined) {
      mutant.firstLine = entry.firstLine;
    }
    if (entry.line !== undefined) {
      mutant.lines = { first: entry.line, count: entry.span };
    }
  }
}

/** The name of mutation run [title] in its notices and progress (`B:182`, `B:190`). */
export function mutationTitle(title: string): string {
  return `Mutation testing: ${title}`;
}

/** The finished mutants of all Infection announced, or of all seen when it announced fewer (`B:191`). */
export function progressText(run: MutationRun): string {
  return `${String(run.finishedCount())} of ${String(Math.max(run.expected, run.mutants.length))} mutants`;
}

/** The notification text of an ended mutation run (`B:183-184`); a dash stands for no score. */
export function finishedText(run: MutationRun, stopped: boolean): string {
  if (stopped) {
    return 'Stopped';
  }
  const score = run.score();
  return `MSI ${score.msi === undefined ? '–' : String(score.msi)}%, ${String(score.escaped)} escaped of ${String(run.mutants.length)} mutants`;
}

/** The error of a run Infection ended before its first mutant (`B:185`). */
export function failedText(exitCode: number | null): string {
  return `Infection exited with code ${exitCode === null ? '–' : String(exitCode)} before mutating anything.`;
}

/** Infection could not start or gave up before its first mutant; one that exits 0 with none found nothing to mutate. */
export function endedBeforeFirstMutant(exitCode: number | null, mutants: number): boolean {
  return exitCode !== 0 && mutants === 0;
}
