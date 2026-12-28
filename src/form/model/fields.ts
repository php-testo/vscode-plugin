import { COVERAGE_ENGINE_LABELS, COVERAGE_ENGINES, COVERAGE_FORMATS, COVERAGE_LEVELS } from '../../coverage/settings';
import { INFECTION_SCOPES } from '../../testo/infection/settings';

/** A section of the form, in the order it shows them (spec S11, criterion 12). */
export type FormSection = 'Test runner' | 'Command line' | 'Filter' | 'Reports' | 'Coverage' | 'Mutation';

export const SECTIONS: readonly FormSection[] = ['Test runner', 'Command line', 'Filter', 'Reports', 'Coverage', 'Mutation'];

/** How a field edits its value: one line, a list of strings, on or off, environment variables, or one of [FieldSpec.options]. */
export type FieldKind = 'text' | 'list' | 'boolean' | 'env' | 'choice';

/** A key a field edits: a run-time key without `testo.`, or one of a named profile's own filter lists. */
export type FieldKey = SettingKey | FilterKey;

/** The run-time keys the form edits (criterion 12). */
export type SettingKey =
  | 'config' | 'runnerOptions' | 'php' | 'phpOptions' | 'executable' | 'cwd' | 'env' | 'reports.html' | 'reports.junit'
  | 'coverage.engine' | 'coverage.turbocovPaths' | 'coverage.level' | 'coverage.formats' | 'coverage.options'
  | 'infection.scope' | 'infection.gitDiffBase' | 'infection.threads' | 'infection.onlyCoveringTestCases'
  | 'infection.withUncovered' | 'infection.timeoutsAsEscaped' | 'infection.mutators' | 'infection.staticAnalysisTool'
  | 'infection.options';

/** A named profile's filter lists (criterion 1); the folder defaults have none. */
export type FilterKey = 'types' | 'suites' | 'groups' | 'excludeGroups';

/** The names a Filter list offers: the `#[Group]` names of the test tree, or a folder's suite names or test types. */
export type OfferedNames = 'groups' | 'suites' | 'types';

/** The names of one folder that Suite and Type offer (spec S20, criteria 6, 7). */
export interface FolderNames {
  readonly suites: readonly string[];
  /** The types of its discovered tests, such as `rector-fixture`. */
  readonly types: readonly string[];
}

/** The test types Testo documents, which Type offers first (spec S20, criterion 7). */
const DOCUMENTED_TYPES: readonly string[] = ['test', 'inline', 'bench'];

/** What a Type field offers: Testo's documented types, then each other one of [discovered], once (spec S20, criterion 7). */
export function offeredTypes(discovered: readonly string[]): string[] {
  return [...new Set([...DOCUMENTED_TYPES, ...discovered])];
}

/** One field of the form. */
export interface FieldSpec {
  readonly key: FieldKey;
  readonly section: FormSection;
  readonly label: string;
  readonly kind: FieldKind;
  /** The flag or variable the field produces, with IDEA's hint where IDEA has one (criterion 13). */
  readonly note: string;
  /** The names a list offers besides typed text: groups (criterion 14), suites or types (spec S20, criteria 6, 7). */
  readonly offers?: OfferedNames;
  /** A choice's values, or the only values a list takes; as package.json lists them. */
  readonly options?: readonly string[];
  /** What a choice shows for each of its [options]; an option without one shows its value. */
  readonly optionLabels?: Readonly<Record<string, string>>;
}

/** Every field, in the order the form shows them; the hints of Filter, Reports, Coverage and Mutation are IDEA's (`ED:122-261`). */
export const FIELDS: readonly FieldSpec[] = [
  {
    key: 'config',
    section: 'Test runner',
    label: 'Configuration file',
    kind: 'text',
    note: '--config <file>, relative to the workspace folder or absolute; empty lets Testo find testo.php',
  },
  {
    key: 'runnerOptions',
    section: 'Test runner',
    label: 'Runner options',
    kind: 'list',
    note: 'Options after run; --teamcity is always added, since the results are read from it',
  },
  { key: 'php', section: 'Command line', label: 'Interpreter', kind: 'text', note: 'The PHP binary that runs the Testo script' },
  {
    key: 'phpOptions',
    section: 'Command line',
    label: 'Interpreter options',
    kind: 'list',
    note: "PHP's own options, before the extension's -d options and the script, e.g. -dmemory_limit=1G",
  },
  {
    key: 'executable',
    section: 'Command line',
    label: 'Testo script',
    kind: 'text',
    note: 'Run through the interpreter; relative to the workspace folder or absolute',
  },
  {
    key: 'cwd',
    section: 'Command line',
    label: 'Working directory',
    kind: 'text',
    note: 'The directory Testo runs in; empty: the directory of the config when it is named testo.php, else the nearest folder above the Testo script that holds testo.php or composer.json, else the workspace folder',
  },
  {
    key: 'env',
    section: 'Command line',
    label: 'Environment variables',
    kind: 'env',
    note: 'Set for every Testo process over the inherited ones; the extension still sets its own Xdebug variables',
  },
  {
    key: 'types',
    section: 'Filter',
    label: 'Type',
    kind: 'list',
    note: 'One --type=<name> per tag, e.g. test, inline, bench; !<name> excludes the type',
    offers: 'types',
  },
  { key: 'suites', section: 'Filter', label: 'Suite', kind: 'list', note: 'One --suite=<name> per tag; type a name and press Enter', offers: 'suites' },
  {
    key: 'groups',
    section: 'Filter',
    label: 'Group',
    kind: 'list',
    note: 'One --group=<name> per tag; names come from the #[Group] attributes of the project',
    offers: 'groups',
  },
  {
    key: 'excludeGroups',
    section: 'Filter',
    label: 'Exclude group',
    kind: 'list',
    note: 'One --group=!<name> per tag: the CLI reads the ! prefix as an exclusion',
    offers: 'groups',
  },
  {
    key: 'reports.html',
    section: 'Reports',
    label: 'HTML report',
    kind: 'boolean',
    note: '--log-html into an extension-managed folder, kept in the run history; it opens in a tab',
  },
  {
    key: 'reports.junit',
    section: 'Reports',
    label: 'JUnit report',
    kind: 'boolean',
    note: '--log-junit into an extension-managed folder, kept in the run history; for external tooling',
  },
  {
    key: 'coverage.engine',
    section: 'Coverage',
    label: 'Preferred engine',
    kind: 'choice',
    options: COVERAGE_ENGINES,
    optionLabels: COVERAGE_ENGINE_LABELS,
    note: 'xdebug sets XDEBUG_MODE=coverage, pcov passes -dpcov.enabled=1, turbocov passes its paths as -dturbocov.collect_paths; Testo picks the driver',
  },
  {
    key: 'coverage.turbocovPaths',
    section: 'Coverage',
    label: 'turbocov paths',
    kind: 'list',
    note: '-dturbocov.collect_paths=<paths joined with :> for engine turbocov; empty leaves it to php.ini',
  },
  {
    key: 'coverage.level',
    section: 'Coverage',
    label: 'Level',
    kind: 'choice',
    options: COVERAGE_LEVELS,
    note: '--coverage-level=<line|branch|path>; auto leaves it to testo.php, or collects branches when Xdebug or turbocov and Cobertura or Clover are on. Branch needs Xdebug, or turbocov, which then gets -dturbocov.branches=1; path needs Xdebug, and turbocov collects branches for it',
  },
  {
    key: 'coverage.formats',
    section: 'Coverage',
    label: 'Reports',
    kind: 'list',
    options: COVERAGE_FORMATS,
    note: 'Reports a Coverage run requests: --coverage-clover / --coverage-cobertura / --coverage-xml; all are applied together',
  },
  {
    key: 'coverage.options',
    section: 'Coverage',
    label: 'Additional options',
    kind: 'list',
    note: 'Arguments added to Coverage runs only, e.g. --coverage-level=branch. The default keeps benchmarks out of coverage',
  },
  {
    key: 'infection.scope',
    section: 'Mutation',
    label: 'Mutate',
    kind: 'choice',
    options: INFECTION_SCOPES,
    note: '--filter with the files the run covers, --git-diff-lines, or no filter at all; Infection takes only one of them',
  },
  {
    key: 'infection.gitDiffBase',
    section: 'Mutation',
    label: 'Git base',
    kind: 'text',
    note: '--git-diff-base for "Lines changed in git", e.g. origin/main; empty is Infection\'s default',
  },
  { key: 'infection.threads', section: 'Mutation', label: 'Threads', kind: 'text', note: '--threads=<n|max>; empty leaves it to infection.json5' },
  {
    key: 'infection.onlyCoveringTestCases',
    section: 'Mutation',
    label: '--only-covering-test-cases',
    kind: 'boolean',
    note: 'Run only the tests covering the mutated line',
  },
  { key: 'infection.withUncovered', section: 'Mutation', label: '--with-uncovered', kind: 'boolean', note: 'Mutate uncovered code too' },
  { key: 'infection.timeoutsAsEscaped', section: 'Mutation', label: '--with-timeouts', kind: 'boolean', note: 'Count timeouts as escaped' },
  {
    key: 'infection.mutators',
    section: 'Mutation',
    label: 'Mutators',
    kind: 'text',
    note: '--mutators, e.g. @default,-MethodCallRemoval; empty leaves it to infection.json5',
  },
  {
    key: 'infection.staticAnalysisTool',
    section: 'Mutation',
    label: 'Static analysis',
    kind: 'text',
    note: '--static-analysis-tool: a mutant the tool rejects counts as killed; empty leaves it off',
  },
  {
    key: 'infection.options',
    section: 'Mutation',
    label: 'Additional options',
    kind: 'list',
    note: 'Appended to the Infection command line last, so they win over the fields above',
  },
];

const FILTER_KEYS: ReadonlySet<FieldKey> = new Set<FieldKey>(['types', 'suites', 'groups', 'excludeGroups']);

export function isFilterKey(key: FieldKey): key is FilterKey {
  return FILTER_KEYS.has(key);
}

/** The run-time keys among [FIELDS]: what the folder defaults show. */
export const SETTING_KEYS: readonly SettingKey[] = FIELDS.map((field) => field.key).filter(
  (key): key is SettingKey => !isFilterKey(key),
);

/** The field of [key]. */
export function fieldOf(key: FieldKey): FieldSpec {
  const field = FIELDS.find((candidate) => candidate.key === key);
  if (field === undefined) {
    throw new Error(`No form field ${key}`);
  }
  return field;
}
