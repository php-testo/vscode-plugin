import { mutationScore, type MutatedFile, type Mutant, type MutantStatus, type MutationRun } from './model';

/** How the Mutations view groups the mutants (criterion 13; `KI:TestoMutationGrouping`). */
export type MutationGrouping = 'file' | 'mutator' | 'status';

/** The view's toggles and what it knows beside the run. */
export interface MutationViewOptions {
  readonly grouping: MutationGrouping;
  /** «Show Only Escaped» (criterion 14). */
  readonly escapedOnly: boolean;
  /** The short names of the mutators «Filter by Mutator» leaves out. */
  readonly hiddenMutators: ReadonlySet<string>;
  /** The files, as the interpreter names them, changed since the run (criterion 17). */
  readonly changed: ReadonlySet<string>;
  /** The mutants, by node id, whose mutation is applied to the source. */
  readonly applied: ReadonlySet<string>;
  /** The mutants, by node id, being rerun. */
  readonly rerunning: ReadonlySet<string>;
  /** Whether Infection still runs, so a mutant with no status is running rather than unfinished. */
  readonly running: boolean;
  /** The 0-based line of a mutant in its local file; undefined when it cannot be read. */
  readonly lineOf: (mutant: Mutant) => number | undefined;
}

/** What a row's icon shows: a mutant's or a status group's status, a running or unfinished mutant, a file, a mutator. */
export type MutationRowIcon = MutantStatus | 'running' | 'unfinished' | 'file' | 'mutator';

interface RowText {
  readonly label: string;
  /** The parts after the label, in order: counts, line, status, marks. */
  readonly description: readonly string[];
  readonly icon: MutationRowIcon;
}

/** One row of the Mutations tree. */
export type MutationViewRow =
  | (RowText & { readonly kind: 'file'; readonly file: MutatedFile })
  | (RowText & { readonly kind: 'group'; readonly grouping: 'mutator' | 'status'; readonly key: string })
  | (RowText & { readonly kind: 'mutant'; readonly mutant: Mutant });

/** IDEA's status order (`KI:TestoMutationModel.kt:15-24`). */
const STATUS_ORDER: readonly MutantStatus[] = [
  'killed',
  'killedBySa',
  'escaped',
  'timedOut',
  'error',
  'syntaxError',
  'notCovered',
  'skipped',
  'ignored',
];

/** `B:235-243`. */
export const STATUS_LABELS: Readonly<Record<MutantStatus, string>> = {
  killed: 'Killed',
  killedBySa: 'Killed by static analysis',
  escaped: 'Escaped',
  timedOut: 'Timed out',
  error: 'Error',
  syntaxError: 'Syntax error',
  notCovered: 'Not covered',
  skipped: 'Skipped',
  ignored: 'Ignored',
};

/** `B:234`. */
const RUNNING = 'Running';
/** Mutants a run that ended left without a result: Infection stopped or crashed while judging them (#673). */
const UNFINISHED = 'Unfinished';
/** The status group key of {@link UNFINISHED}; `''` is the key of the mutants being judged now. */
const UNFINISHED_KEY = 'unfinished';
/** The order of the status groups: the mutants without a status first. */
const GROUP_ORDER: readonly string[] = ['', UNFINISHED_KEY, ...STATUS_ORDER];
/** `B:228`. */
export const CHANGED_TEXT = 'changed since the run';

/** The top rows of the view (`KI:TestoMutationPanel.kt:488-494`). */
export function mutationRoots(run: MutationRun, options: MutationViewOptions): MutationViewRow[] {
  const grouping = options.grouping;
  if (grouping === 'file') {
    return run.files
      .filter((file) => file.mutants.some((each) => shown(each, options)))
      .sort((a, b) => compare(a.name, b.name))
      .map((file) => fileRow(file, options));
  }
  const keys = [...new Set(run.mutants.filter((each) => shown(each, options)).map((each) => groupKey(each, grouping, options)))];
  const sorted = grouping === 'mutator' ? keys.sort(compare) : keys.sort((a, b) => GROUP_ORDER.indexOf(a) - GROUP_ORDER.indexOf(b));
  return sorted.map((key) => groupRow(run, grouping, key, options));
}

/** The mutants under [row] (`KI:TestoMutationPanel.kt:495-498`). */
export function mutationChildren(run: MutationRun, row: MutationViewRow, options: MutationViewOptions): MutationViewRow[] {
  if (row.kind === 'file') {
    return row.file.mutants
      .filter((each) => shown(each, options))
      .sort((a, b) => offset(a) - offset(b))
      .map((each) => mutantRow(run, each, options));
  }
  if (row.kind === 'group') {
    return groupMutants(run, row.grouping, row.key, options)
      .sort((a, b) => compare(fileName(run, a), fileName(run, b)) || offset(a) - offset(b))
      .map((each) => mutantRow(run, each, options));
  }
  return [];
}

/** «Show Only Escaped» and «Filter by Mutator»; a mutant rerun from the view stays, so its change can be seen. */
function shown(mutant: Mutant, options: MutationViewOptions): boolean {
  const escapedOrWas = mutant.status === 'escaped' || mutant.previousStatus === 'escaped' || options.rerunning.has(mutant.nodeId);
  return (!options.escapedOnly || escapedOrWas) && !options.hiddenMutators.has(mutant.mutator);
}

/** A status group's key is the status, `''` for mutants being judged now, {@link UNFINISHED_KEY} for those left without one. */
function groupKey(mutant: Mutant, grouping: 'mutator' | 'status', options: MutationViewOptions): string {
  if (grouping === 'mutator') {
    return mutant.mutator;
  }
  return mutant.status ?? (isJudged(mutant, options) ? '' : UNFINISHED_KEY);
}

/** Whether [mutant] has no result and nothing judges it now: its run ended before its result (#673). */
export function isUnfinished(mutant: Mutant, options: MutationViewOptions): boolean {
  return mutant.status === undefined && !isJudged(mutant, options);
}

/** Whether Infection is judging [mutant] now: its run or its rerun is going on. */
function isJudged(mutant: Mutant, options: MutationViewOptions): boolean {
  return options.running || options.rerunning.has(mutant.nodeId);
}

function groupMutants(run: MutationRun, grouping: 'mutator' | 'status', key: string, options: MutationViewOptions): Mutant[] {
  return run.mutants.filter((each) => shown(each, options) && groupKey(each, grouping, options) === key);
}

function fileRow(file: MutatedFile, options: MutationViewOptions): MutationViewRow {
  const statuses = file.mutants.flatMap((each) => (each.status === undefined ? [] : [each.status]));
  const escaped = statuses.filter((status) => status === 'escaped').length;
  const score = mutationScore(statuses);
  const description = [
    ...(escaped > 0 ? [`${String(escaped)} escaped`] : []),
    `${String(statuses.length)} of ${String(file.mutants.length)}`,
    ...(score.msi === undefined ? [] : [`${String(score.msi)}% (${String(score.defeated)}/${String(score.considered)})`]),
    ...(options.changed.has(file.path) ? [CHANGED_TEXT] : []),
  ];
  return { kind: 'file', file, label: file.name, description, icon: 'file' };
}

function groupRow(run: MutationRun, grouping: 'mutator' | 'status', key: string, options: MutationViewOptions): MutationViewRow {
  const mutants = groupMutants(run, grouping, key, options);
  const escaped = mutants.filter((each) => each.status === 'escaped').length;
  const description = [...(escaped > 0 && grouping !== 'status' ? [`${String(escaped)} escaped`] : []), String(mutants.length)];
  if (grouping === 'mutator') {
    return { kind: 'group', grouping, key, label: key, description, icon: 'mutator' };
  }
  if (key === '' || key === UNFINISHED_KEY) {
    const running = key === '';
    return { kind: 'group', grouping, key, label: running ? RUNNING : UNFINISHED, description, icon: running ? 'running' : 'unfinished' };
  }
  const status = key as MutantStatus;
  return { kind: 'group', grouping, key, label: STATUS_LABELS[status], description, icon: status };
}

function mutantRow(run: MutationRun, mutant: Mutant, options: MutationViewOptions): MutationViewRow {
  const file = fileName(run, mutant);
  const label = options.grouping === 'file' ? mutant.mutator : options.grouping === 'mutator' ? file : `${mutant.mutator} · ${file}`;
  const line = options.lineOf(mutant);
  const status = mutant.status;
  const previous = mutant.previousStatus;
  const statusText =
    previous === undefined || previous === status
      ? status === undefined
        ? undefined
        : STATUS_LABELS[status]
      : `${STATUS_LABELS[previous]} → ${status === undefined ? RUNNING : STATUS_LABELS[status]}`;
  const mark = options.applied.has(mutant.nodeId)
    ? 'applied'
    : options.grouping !== 'file' && options.changed.has(mutant.file)
      ? CHANGED_TEXT
      : undefined;
  const description = [
    ...(line === undefined ? [] : [`line ${String(line + 1)}`]),
    ...(statusText === undefined ? [] : [statusText]),
    ...(mark === undefined ? [] : [mark]),
  ];
  const icon: MutationRowIcon = status ?? (isJudged(mutant, options) ? 'running' : 'unfinished');
  return { kind: 'mutant', mutant, label, description, icon };
}

function fileName(run: MutationRun, mutant: Mutant): string {
  return run.files.find((file) => file.path === mutant.file)?.name ?? mutant.file;
}

function offset(mutant: Mutant): number {
  return mutant.start ?? Number.MAX_SAFE_INTEGER;
}

function compare(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/** The row [mutant] sits under in the view, to reveal it (criterion 24); undefined while a filter hides it. */
export function mutantParent(run: MutationRun, mutant: Mutant, options: MutationViewOptions): MutationViewRow | undefined {
  return mutationRoots(run, options).find((root) => mutationChildren(run, root, options).some((row) => row.kind === 'mutant' && row.mutant === mutant));
}

/** A row's id in the tree, the same for the row of each refresh, so the view can find a row it is asked to reveal. */
export function rowId(row: MutationViewRow): string {
  return row.kind === 'file' ? `file:${row.file.path}` : row.kind === 'group' ? `group:${row.grouping}:${row.key}` : `mutant:${row.mutant.nodeId}`;
}
