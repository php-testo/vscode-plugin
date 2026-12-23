import { normalizePath, type TestLocation } from './locationHint';

/** How every Testo process of a run is started, apart from what it selects. */
export interface CommandOptions {
  /** Options after `run`; `--teamcity` is added when missing, since the results are read from it. */
  readonly runnerOptions: readonly string[];
  /** The configuration file for `--config`; without it Testo reads `./testo.php`. */
  readonly config?: string;
}

const TEAMCITY = '--teamcity';

/**
 * The most characters of `--path` and `--filter` arguments one process gets. Windows refuses a command line over
 * 32 767 characters; the PHP path, the script and the options come on top of the selectors.
 */
export const SELECTOR_BUDGET = 8000;

/** The Testo processes one run needs, and the targets it cannot run because they lie outside the working directory. */
export interface Invocations {
  /** One argument list per Testo process, each after the script path. */
  readonly argumentLists: readonly (readonly string[])[];
  readonly outside: readonly string[];
}

/**
 * The Testo command lines that run [targets] from [workingDirectory]; undefined targets run everything.
 * Whole files and filtered targets go to separate processes: Testo ANDs `--path` with `--filter`, so a filter would
 * narrow a whole file down to the filtered tests.
 */
export function buildInvocations(
  targets: readonly TestLocation[] | undefined,
  workingDirectory: string,
  options: CommandOptions,
): Invocations {
  const base = [
    'run',
    ...options.runnerOptions,
    ...(options.runnerOptions.includes(TEAMCITY) ? [] : [TEAMCITY]),
    ...(options.config === undefined ? [] : ['--config', options.config]),
  ];
  if (targets === undefined) {
    return { argumentLists: [base], outside: [] };
  }
  const outside: string[] = [];
  const whole: Selector[] = [];
  const filtered: Selector[] = [];
  for (const target of targets) {
    const path = relativePath(target.path, workingDirectory);
    if (path === undefined) {
      outside.push(target.path);
      continue;
    }
    const filter = filterOf(target);
    if (filter === undefined) {
      whole.push({ path });
    } else {
      filtered.push({ path, filter });
    }
  }
  // The working directory as a target already covers every other whole target.
  const wholeGroups = whole.some((selector) => selector.path === '') ? [{ path: '' }] : whole;
  const argumentLists = [wholeGroups, filtered]
    .flatMap((selectors) => withinBudget(selectors))
    .map((selectors) => [...base, ...selectorArguments(selectors)]);
  return { argumentLists, outside };
}

/** [selectors] in groups whose arguments stay within {@link SELECTOR_BUDGET}; one group per process. */
function withinBudget(selectors: readonly Selector[]): Selector[][] {
  const groups: Selector[][] = [];
  let group: Selector[] = [];
  let used = 0;
  for (const selector of selectors) {
    const cost = selectorArguments([selector]).join(' ').length + 1;
    if (group.length > 0 && used + cost > SELECTOR_BUDGET) {
      groups.push(group);
      group = [];
      used = 0;
    }
    group.push(selector);
    used += cost;
  }
  return group.length > 0 ? [...groups, group] : groups;
}

/** One target as Testo selects it: a path relative to the working directory ('' for all of it) and a filter. */
interface Selector {
  readonly path: string;
  readonly filter?: string;
}

function selectorArguments(selectors: readonly Selector[]): string[] {
  const paths = unique(selectors.map((selector) => selector.path));
  const filters = unique(selectors.flatMap((selector) => (selector.filter === undefined ? [] : [selector.filter])));
  // The working directory itself is everything: a path option would only narrow it.
  const pathArguments = paths.includes('') ? [] : paths.flatMap((path) => ['--path', path]);
  return [...pathArguments, ...filters.flatMap((filter) => ['--filter', filter])];
}

/** The `--filter` value that selects one class, method or function; undefined for a whole file. */
export function filterOf(target: TestLocation): string | undefined {
  if (target.symbol === undefined) {
    return undefined;
  }
  const symbol = target.symbol.replace(/^\\/, '');
  return target.member === undefined ? symbol : `${symbol}::${target.member}`;
}

/** [path] relative to [directory] with forward slashes, '' for the directory itself, undefined outside it. */
function relativePath(path: string, directory: string): string | undefined {
  const file = normalizePath(path).replace(/\/$/, '');
  const root = normalizePath(directory).replace(/\/$/, '');
  if (file === root) {
    return '';
  }
  return file.startsWith(`${root}/`) ? file.slice(root.length + 1) : undefined;
}

function unique(values: readonly string[]): string[] {
  return [...new Set(values)];
}
