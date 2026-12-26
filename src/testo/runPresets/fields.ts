import { COVERAGE_LEVELS, type CoverageLevel } from '../../coverage/settings';
import { joinArguments, splitArguments } from '../commandLine';
import { INFECTION_SCOPES, isInfectionThreads, type InfectionScope } from '../infection/settings';
import { expandPath, storedPath, type PresetContext } from './macros';
import { DEFAULT_PRESET_VALUES, type PresetEngine, type PresetValues } from './values';

/** What a field's want gives to say: whatever the file holds there, the values have no say in it. */
export const KEEP = Symbol('keep');

/** An attribute IDEA has a field for: how its text reads, what the values want there, and how a value is written. */
export interface AttributeField<T> {
  /** The value of the attribute's [text], or of an absent attribute when undefined: IDEA's default. */
  readonly read: (text: string | undefined, context: PresetContext) => T;
  readonly want: (values: PresetValues) => T | typeof KEEP;
  readonly format: (value: T, context: PresetContext) => string;
  /**
   * The attribute's text for [values]: as read while the values want what it reads as, else the wanted value, a default
   * left out; undefined leaves the attribute out.
   */
  readonly text: (values: PresetValues, context: PresetContext, original: string | undefined) => string | undefined;
}

function field<T>(
  read: AttributeField<T>['read'],
  want: AttributeField<T>['want'],
  format: AttributeField<T>['format'],
): AttributeField<T> {
  const text = (values: PresetValues, context: PresetContext, original: string | undefined): string | undefined => {
    const wanted = want(values);
    if (wanted === KEEP || (original !== undefined && sameValue(read(original, context), wanted))) {
      return original;
    }
    return sameValue(wanted, read(undefined, context)) ? undefined : format(wanted, context);
  };
  return { read, want, format, text };
}

/** Whether two values read from a file, or wanted, are the same. */
export function sameValue(a: unknown, b: unknown): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

const flag =
  (fallback: boolean) =>
  (text: string | undefined): boolean =>
    text === 'true' ? true : text === 'false' ? false : fallback;

const args =
  (fallback: readonly string[]) =>
  (text: string | undefined): readonly string[] =>
    text === undefined ? fallback : splitArguments(text);

const plain = (text: string | undefined): string => text ?? '';

const path = (text: string | undefined, context: PresetContext): string => (text === undefined ? '' : expandPath(text, context));

function oneOf<T extends string>(choices: readonly string[], fallback: T): (text: string | undefined) => T {
  return (text) => (text !== undefined && choices.includes(text) ? (text as T) : fallback);
}

const D = DEFAULT_PRESET_VALUES;
const text = (value: string): string => value;
const bool = (value: boolean): string => String(value);
const list = (value: readonly string[]): string => joinArguments(value);

/** The attributes of `<TestoRunnerSettings>` the values read and write (spec S14, appendix). */
export const RUNNER_FIELDS = {
  configuration_file: field(path, (v) => (v.config === '' ? KEEP : v.config), storedPath),
  // A missing `options` of a present element is null in IDEA, no options (`K:launch/TestoSavedConfiguration.kt:233`);
  // the default options belong to a missing element, which `readConfiguration` reads.
  options: field(args([]), (v) => v.runnerOptions, list),
  use_alternative_configuration_file: field(flag(false), (v) => v.config !== '', bool),
  coverage_clover: field(flag(false), (v) => v.coverageFormats.includes('clover'), bool),
  coverage_cobertura: field(flag(true), (v) => v.coverageFormats.includes('cobertura'), bool),
  coverage_xml: field(flag(true), (v) => v.coverageFormats.includes('coverage-xml'), bool),
  coverage_level: field(oneOf<CoverageLevel>(COVERAGE_LEVELS, D.coverageLevel), (v) => v.coverageLevel, text),
  coverage_options: field(args(D.coverageOptions), (v) => v.coverageOptions, list),
  log_html: field(flag(true), (v) => v.reportsHtml, bool),
  log_junit: field(flag(true), (v) => v.reportsJunit, bool),
  infection_scope: field(oneOf<InfectionScope>(INFECTION_SCOPES, D.infection.scope), (v) => v.infection.scope, text),
  infection_git_diff_base: field(plain, (v) => v.infection.gitDiffBase, text),
  infection_threads: field((t) => (t !== undefined && isInfectionThreads(t) ? t.trim() : ''), (v) => v.infection.threads, text),
  infection_only_covering_test_cases: field(flag(false), (v) => v.infection.onlyCoveringTestCases, bool),
  infection_with_uncovered: field(flag(false), (v) => v.infection.withUncovered, bool),
  infection_timeouts_as_escaped: field(flag(false), (v) => v.infection.timeoutsAsEscaped, bool),
  infection_mutators: field(plain, (v) => v.infection.mutators, text),
  infection_static_analysis_tool: field(plain, (v) => v.infection.staticAnalysisTool, text),
  infection_options: field(args(D.infection.options), (v) => v.infection.options, list),
  binary: field((t, c) => (t === undefined || t === '' ? D.executable : expandPath(t, c)), (v) => v.executable, storedPath),
};

/**
 * Every attribute of `<TestoRunnerSettings>` in the order IDEA writes them (`BL:persistence.txt:12`); the ones without
 * a field are kept as read. The legacy single-value lists are read, never written.
 */
export const RUNNER_ORDER = [
  'configuration_file', 'directory', 'file', 'method', 'scope', 'selected_type', 'options',
  'use_alternative_configuration_file', 'command', 'parallel', 'coverage_clover', 'coverage_cobertura', 'coverage_xml',
  'coverage_level', 'coverage_options', 'log_html', 'log_junit', 'infection_scope', 'infection_git_diff_base',
  'infection_threads', 'infection_only_covering_test_cases', 'infection_with_uncovered', 'infection_timeouts_as_escaped',
  'infection_mutators', 'infection_static_analysis_tool', 'infection_options', 'binary', 'interpreter_id',
] as const;

export const LEGACY_LISTS = ['group', 'exclude_group', 'suite', 'testo_type'] as const;

/** The attributes of `<CommandLine>` the values read and write. */
export const COMMAND_LINE_FIELDS = {
  parameters: field(args(D.phpOptions), (v) => v.phpOptions, list),
  workingDirectory: field(path, (v) => v.cwd, storedPath),
};

/** The attributes of `<CommandLine>` in the serializer's order (`K:launch/TestoSavedConfiguration.kt`). */
export const COMMAND_LINE_ORDER = ['parameters', 'pass_parent_envs', 'workingDirectory'] as const;

const ENGINES: Readonly<Record<string, Exclude<PresetEngine, object>>> = { xdebug: 'xdebug', pcov: 'pcov', turbocov: 'turbocov' };

/** The name a preset file gives each engine: IDEA's, and the Testo guide's «Turbocov», which IDEA lacks (S16 Q3). */
const ENGINE_NAMES: Readonly<Record<Exclude<PresetEngine, object>, string>> = { xdebug: 'XDebug', pcov: 'PCov', turbocov: 'Turbocov' };

/** The `coverageEngine` option of `<TestoRunnerSettings>`: IDEA's names, matched without case. */
export const ENGINE_FIELD: AttributeField<PresetEngine> = field(
  (t) => (t === undefined ? D.coverageEngine : (ENGINES[t.toLowerCase()] ?? { unsupported: t })),
  (v) => v.coverageEngine,
  (engine) => (typeof engine === 'string' ? ENGINE_NAMES[engine] : engine.unsupported),
);

/** A list of `<TestoRunnerSettings>` and the values it holds. */
export type RunnerList = 'exclude_groups' | 'groups' | 'suites' | 'testo_types';

export const LIST_VALUES: Readonly<Record<RunnerList, (values: PresetValues) => readonly string[]>> = {
  exclude_groups: (v) => v.excludeGroups,
  groups: (v) => v.groups,
  suites: (v) => v.suites,
  testo_types: (v) => v.types,
};

/**
 * The children of `<TestoRunnerSettings>` in the serializer's order: options by name, lists by element; the options of
 * one run of a single data set or of parallel workers are kept as read.
 */
export const RUNNER_CHILDREN = [
  { option: 'coverageEngine' },
  { option: 'dataProviderIndex' },
  { option: 'dataSetIndex' },
  { list: 'exclude_groups' },
  { list: 'groups' },
  { option: 'parallelTestingEnabled' },
  { list: 'suites' },
  { list: 'testo_types' },
] as const satisfies readonly ({ readonly option: string } | { readonly list: RunnerList })[];
