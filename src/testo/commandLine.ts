import * as path from 'node:path';
import { isAtLeast } from './installedVersion';
import { normalizePath, type TestLocation } from './locationHint';

/** How every Testo process of a run is started, apart from what it selects. */
export interface CommandOptions {
  /** Options after `run`; `--teamcity` is added when missing, since the results are read from it. */
  readonly runnerOptions: readonly string[];
  /** The configuration file for `--config`; without it Testo reads `./testo.php`. */
  readonly config?: string;
}

const TEAMCITY = '--teamcity';
const LOG_HTML = '--log-html';
const LOG_JUNIT = '--log-junit';

/** The first Testo with `--log-html` and the `testoReport` message. */
export const HTML_REPORT_TESTO = '0.10.41';

/** The reports the settings ask of each Testo process, and the Testo version they depend on. */
export interface ReportPlan {
  readonly html: boolean;
  readonly junit: boolean;
  /** The installed Testo version; undefined when unknown, which counts as too old for `--log-html`. */
  readonly testoVersion?: string;
}

/**
 * The extension's own report flags for one process (S5 criteria 1–3): the HTML and JUnit reports into [processFolder],
 * each only when its setting is on and the user's [runnerOptions] do not already name it; HTML only for Testo
 * {@link HTML_REPORT_TESTO} or later. A [processFolder] that starts with `/` may be a container's (spec S10, criterion 18):
 * it is joined with forward slashes.
 */
export function reportArguments(runnerOptions: readonly string[], plan: ReportPlan, processFolder: string): string[] {
  const join = (folder: string, name: string): string =>
    folder.startsWith('/') ? path.posix.join(folder, name) : path.join(folder, name);
  const html = plan.html && !passes(runnerOptions, LOG_HTML) && isAtLeast(plan.testoVersion, HTML_REPORT_TESTO);
  const junit = plan.junit && !passes(runnerOptions, LOG_JUNIT);
  return [
    ...(html ? [`${LOG_HTML}=${join(processFolder, 'report.html')}`] : []),
    ...(junit ? [`${LOG_JUNIT}=${join(processFolder, 'junit.xml')}`] : []),
  ];
}

/** Whether the HTML report is asked for but left out because the Testo version is older or unknown (criterion 4). */
export function htmlNeedsNewerTesto(runnerOptions: readonly string[], plan: ReportPlan): boolean {
  return plan.html && !passes(runnerOptions, LOG_HTML) && !isAtLeast(plan.testoVersion, HTML_REPORT_TESTO);
}

/** Whether [options] hold [flag], bare or as `flag=value`. */
function passes(options: readonly string[], flag: string): boolean {
  return options.some((option) => option === flag || option.startsWith(`${flag}=`));
}

/**
 * The most characters of `--path` and `--filter` arguments one process gets. Windows refuses a command line over
 * 32 767 characters; the PHP path, the script and the options come on top of the selectors.
 */
export const SELECTOR_BUDGET = 8000;

/** The Testo processes one run needs, and the targets it cannot run because they lie outside the working directory. */
export interface Invocations {
  /** One argument list per Testo process, each after the script path. */
  readonly argumentLists: readonly (readonly string[])[];
  /** The targets each process of {@link argumentLists} runs, in the same order; none for a run of everything. */
  readonly targetLists: readonly (readonly TestLocation[])[];
  /** The parts of each process of {@link argumentLists}, for a caller that adds coverage, filter or report arguments. */
  readonly processes: readonly ProcessArguments[];
  readonly outside: readonly string[];
}

/** The parts of one process's Testo arguments, which {@link processArguments} puts in order. */
export interface ProcessArguments {
  /** `run` and the runner options with `--teamcity`. */
  readonly leading: readonly string[];
  readonly coverage?: readonly string[];
  /** Each one becomes `--type <t>`. */
  readonly types?: readonly string[];
  /** `--suite` and `--group` arguments of a profile (spec S11, criterion 8). */
  readonly filter?: readonly string[];
  readonly reports?: readonly string[];
  readonly config?: string;
  /** `--path` and `--filter` arguments. */
  readonly selectors: readonly string[];
}

/**
 * The arguments of one process in the order of spec S11 criterion 8 (`BL:command-run.txt:80,98,128-152`): runner
 * options, coverage, `--type`, `--suite` and `--group`, reports, `--config`, selectors.
 */
export function processArguments(parts: ProcessArguments): string[] {
  return [
    ...parts.leading,
    ...(parts.coverage ?? []),
    ...(parts.types ?? []).flatMap((type) => ['--type', type]),
    ...(parts.filter ?? []),
    ...(parts.reports ?? []),
    ...(parts.config === undefined ? [] : ['--config', parts.config]),
    ...parts.selectors,
  ];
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
  const leading = leadingArguments(options);
  const config = options.config === undefined ? {} : { config: options.config };
  if (targets === undefined) {
    const parts: ProcessArguments = { leading, ...config, selectors: [] };
    return { argumentLists: [processArguments(parts)], targetLists: [[]], processes: [parts], outside: [] };
  }
  const outside: string[] = [];
  const whole: Selector[] = [];
  const filtered = new Map<string | undefined, Selector[][]>();
  for (const target of targets) {
    const path = relativePath(target.path, workingDirectory);
    if (path === undefined) {
      outside.push(target.path);
      continue;
    }
    const filter = filterOf(target);
    if (filter === undefined) {
      whole.push({ path, target });
    } else {
      const type = testTypeOf(target);
      const groups = filtered.get(type) ?? [];
      addSharingNoTest(groups, { path, filter, test: testKey(target), target });
      filtered.set(type, groups);
    }
  }
  // The working directory as a target already covers every other whole target.
  const everything = whole.find((selector) => selector.path === '');
  const wholeGroups = everything === undefined ? whole : [everything];
  const processes: { type?: string; selectors: Selector[] }[] = withinBudget(wholeGroups).map((selectors) => ({ selectors }));
  for (const [type, groups] of filtered) {
    for (const selectors of groups.flatMap((group) => withinBudget(group))) {
      processes.push(type === undefined ? { selectors } : { type, selectors });
    }
  }
  const parts = processes.map(
    ({ type, selectors }): ProcessArguments => ({
      leading,
      ...(type === undefined ? {} : { types: [type] }),
      ...config,
      selectors: selectorArguments(selectors),
    }),
  );
  const targetLists = processes.map(({ selectors }) => selectors.map((selector) => selector.target));
  return { argumentLists: parts.map(processArguments), targetLists, processes: parts, outside };
}

/** `run`, the runner options with `--teamcity`, and `--config` when given: what every process starts with. */
export function baseArguments(options: CommandOptions): string[] {
  return [...leadingArguments(options), ...(options.config === undefined ? [] : ['--config', options.config])];
}

/** `run` and the runner options with `--teamcity`. */
function leadingArguments(options: CommandOptions): string[] {
  return ['run', ...options.runnerOptions, ...(options.runnerOptions.includes(TEAMCITY) ? [] : [TEAMCITY])];
}

/**
 * Puts [selector] into the first group that holds no other selector of its test, else into a new group: Testo keeps
 * one data pointer per method, so a second filter on one method in the same process would replace the first.
 */
function addSharingNoTest(groups: Selector[][], selector: Selector): void {
  const group = groups.find((candidate) => candidate.every((other) => other.test !== selector.test));
  if (group === undefined) {
    groups.push([selector]);
  } else {
    group.push(selector);
  }
}

/** The method or function a target belongs to, whatever data set or kind of it the target is. */
function testKey(target: TestLocation): string {
  return `${target.symbol ?? ''}::${target.member ?? ''}`;
}

/**
 * The `--type` an item runs with, from its kind alone: its own kind, `test` for a data child that has none (a
 * provider), the run type of a case of its own (a Rector class), and none for a method, function, other class or file,
 * which selects every type.
 */
export function testTypeOf(target: TestLocation): string | undefined {
  return target.kind ?? target.runType ?? (target.coordinates === undefined ? undefined : 'test');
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
  /** The method or function the filter selects in, for {@link addSharingNoTest}. */
  readonly test?: string;
  readonly target: TestLocation;
}

function selectorArguments(selectors: readonly Selector[]): string[] {
  const paths = unique(selectors.map((selector) => selector.path));
  const filters = unique(selectors.flatMap((selector) => (selector.filter === undefined ? [] : [selector.filter])));
  // The working directory itself is everything: a path option would only narrow it.
  const pathArguments = paths.includes('') ? [] : paths.flatMap((path) => ['--path', path]);
  return [...pathArguments, ...filters.flatMap((filter) => ['--filter', filter])];
}

/**
 * The `--filter` value that selects one class, method, function or data set: the hint tail with its coordinates;
 * undefined for a whole file.
 */
export function filterOf(target: TestLocation): string | undefined {
  if (target.symbol === undefined) {
    return undefined;
  }
  const symbol = target.symbol.replace(/^\\/, '');
  const name = target.member === undefined ? symbol : `${symbol}::${target.member}`;
  return target.coordinates === undefined ? name : `${name}:${target.coordinates}`;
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

/** Whether [args] name a config file: `--config`, bare or as `--config=value`. */
export function namesConfig(args: readonly string[]): boolean {
  return passes(args, '--config');
}

/**
 * [text] split at spaces outside single or double quotes, the quotes dropped (spec S8, Q4). A quoted part joins the
 * text around it; an unclosed quote runs to the end.
 */
export function splitArguments(text: string): string[] {
  return splitQuoted(text).map((part) => part.text);
}

/**
 * [args] as one text that {@link splitArguments} reads back as [args]: an empty argument, or one with a space or a
 * quote, is quoted with the quote it does not hold; one with both is written as single-quoted parts with each `'`
 * double-quoted between them, which splitArguments joins into one argument.
 */
export function joinArguments(args: readonly string[]): string {
  return args.map(quoteArgument).join(' ');
}

function quoteArgument(arg: string): string {
  if (arg !== '' && !/[ "']/.test(arg)) {
    return arg;
  }
  if (!arg.includes('"')) {
    return `"${arg}"`;
  }
  return arg
    .split("'")
    .map((part) => `'${part}'`)
    .join(`"'"`);
}

/**
 * The arguments of «Testo: Run with Arguments…» (spec S8, criterion 16): [text] split as {@link splitArguments}, a
 * leading unquoted `testo run` or `run` dropped, since the base already starts with `run`.
 */
export function freeArguments(text: string): string[] {
  const parts = splitQuoted(text);
  const bare = (index: number, word: string): boolean => {
    const part = parts.at(index);
    return part !== undefined && part.text === word && !part.quoted;
  };
  const drop = bare(0, 'testo') && bare(1, 'run') ? 2 : bare(0, 'run') ? 1 : 0;
  return parts.slice(drop).map((part) => part.text);
}

function splitQuoted(text: string): { text: string; quoted: boolean }[] {
  const parts: { text: string; quoted: boolean }[] = [];
  let current: { text: string; quoted: boolean } | undefined;
  let quote: string | undefined;
  for (const char of text) {
    if (quote !== undefined) {
      if (char === quote) {
        quote = undefined;
      } else if (current !== undefined) {
        current.text += char;
      }
    } else if (char === ' ') {
      current = undefined;
    } else {
      if (current === undefined) {
        current = { text: '', quoted: false };
        parts.push(current);
      }
      if (char === '"' || char === "'") {
        quote = char;
        current.quoted = true;
      } else {
        current.text += char;
      }
    }
  }
  return parts;
}
