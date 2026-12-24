import { DEFAULT_INFECTION_SETTINGS, type InfectionSettings } from './settings';

/**
 * Windows caps a whole command line at 32 KB; past this the covered-files filter is dropped and Infection mutates
 * everything the coverage covers, the same set, only slower to generate (`KI:TestoInfectionArguments.kt:39-41`).
 */
export const MAX_FILTER_LENGTH = 8_000;

/** One Infection process over a coverage folder (spec S9, criteria 6, 7, 18). */
export interface InfectionRun {
  /** The folder holding `coverage-xml/` and `junit.xml`, as the interpreter names it. */
  readonly coverage: string;
  /** The covered sources, relative to the project root as coverage-xml names them. */
  readonly sourceFiles: readonly string[];
  readonly htmlReport?: string;
  readonly textLog?: string;
  readonly settings?: InfectionSettings;
  /** One mutant alone (a rerun): its hash and the file it is in as the coverage names it. */
  readonly mutant?: { readonly id: string; readonly file?: string };
  /** A file or folder the run is narrowed to, as {@link pathFilter} gives it. */
  readonly filter?: string;
}

/** The arguments of Infection after its binary, in the order of `KI:TestoInfectionArguments.kt:44-87`. */
export function infectionArguments(run: InfectionRun): string[] {
  const settings = run.settings ?? DEFAULT_INFECTION_SETTINGS;
  const args = [
    `--coverage=${run.coverage}`,
    '--skip-initial-tests',
    '--test-framework=testo',
    '--teamcity',
    '--no-progress',
    '--no-interaction',
    // A --min-msi from infection.json5 fails a run with nothing to mutate, which then looks like Infection failing.
    '--ignore-msi-with-no-mutations',
    ...scopeArguments(run, settings),
  ];
  const optional = (flag: string, value: string): string[] => (value.trim() === '' ? [] : [`${flag}=${value.trim()}`]);
  args.push(...optional('--threads', settings.threads));
  if (settings.onlyCoveringTestCases) {
    args.push('--only-covering-test-cases');
  }
  if (settings.withUncovered) {
    args.push('--with-uncovered');
  }
  if (settings.timeoutsAsEscaped) {
    args.push('--with-timeouts');
  }
  args.push(...optional('--mutators', settings.mutators), ...optional('--static-analysis-tool', settings.staticAnalysisTool));
  if (run.htmlReport !== undefined) {
    args.push(`--logger-html=${run.htmlReport}`);
  }
  if (run.textLog !== undefined) {
    args.push(`--logger-text=${run.textLog}`, '--log-verbosity=all');
  }
  // Last, so a flag given here wins over the same flag set above.
  args.push(...settings.options);
  return args;
}

function scopeArguments(run: InfectionRun, settings: InfectionSettings): string[] {
  if (run.mutant !== undefined) {
    return [...(run.mutant.file === undefined ? [] : [`--filter=${run.mutant.file}`]), `--id=${run.mutant.id}`];
  }
  if (run.filter !== undefined) {
    return [`--filter=${run.filter}`];
  }
  switch (settings.scope) {
    case 'git-lines':
      return ['--git-diff-lines', ...(settings.gitDiffBase.trim() === '' ? [] : [`--git-diff-base=${settings.gitDiffBase.trim()}`])];
    case 'all':
      return [];
    case 'covered': {
      // Without --with-uncovered Infection skips every file the coverage has no test for, so a filter changes nothing.
      const filter = settings.withUncovered ? coveredFilter(run.sourceFiles) : undefined;
      return filter === undefined ? [] : [`--filter=${filter}`];
    }
  }
}

/** The covered files joined by commas; undefined when there are none or the list passes {@link MAX_FILTER_LENGTH}. */
export function coveredFilter(sourceFiles: readonly string[]): string | undefined {
  const filter = sourceFiles.join(',');
  return filter !== '' && filter.length <= MAX_FILTER_LENGTH ? filter : undefined;
}

/**
 * [relative], a file or folder as the coverage names it under its [root], as a `--filter` naming only that path
 * (`KI:TestoInfectionArguments.kt:89-107`): a plain filter is a substring of each path, so it goes in as a `#`-delimited
 * regex with every other character escaped, and commas, which Infection splits on, as `\x2C`.
 */
export function pathFilter(relative: string, root: string | undefined): string {
  return pathFilterOf(root === undefined ? `/${relative}` : `${root.replace(/\\/g, '/').replace(/\/+$/, '')}/${relative}`);
}

/** [full], a file or folder as the interpreter names it, as a `--filter` naming only that path: a rerun of a whole file. */
export function pathFilterOf(full: string): string {
  const escaped = full.replace(/\\/g, '/').replace(/[^\p{L}\p{N}/_]/gu, (char) => (char === ',' ? '\\x2C' : `\\${char}`));
  return `#${escaped}#`;
}
