/** A section of the form, in the order it shows them (spec S11, criterion 12). */
export type FormSection = 'Test runner' | 'Command line' | 'Filter' | 'Reports';

export const SECTIONS: readonly FormSection[] = ['Test runner', 'Command line', 'Filter', 'Reports'];

/** How a field edits its value: one line, a list of strings, on or off, or environment variables. */
export type FieldKind = 'text' | 'list' | 'boolean' | 'env';

/** A key a field edits: a run-time key without `testo.`, or one of a named profile's own filter lists. */
export type FieldKey = SettingKey | FilterKey;

/** The run-time keys the form edits in S11.2 (criterion 12; Coverage and Mutation come with S11.3). */
export type SettingKey = 'config' | 'runnerOptions' | 'php' | 'phpOptions' | 'executable' | 'cwd' | 'env' | 'reports.html' | 'reports.junit';

/** A named profile's filter lists (criterion 1); the folder defaults have none. */
export type FilterKey = 'types' | 'suites' | 'groups' | 'excludeGroups';

/** One field of the form. */
export interface FieldSpec {
  readonly key: FieldKey;
  readonly section: FormSection;
  readonly label: string;
  readonly kind: FieldKind;
  /** The flag or variable the field produces, with IDEA's hint where IDEA has one (criterion 13). */
  readonly note: string;
  /** Groups and Excluded groups offer the `#[Group]` names of the test tree (criterion 14). */
  readonly offersGroups?: true;
}

/** Every field, in the order the form shows them; the hints of Filter and Reports are IDEA's (`ED:122-160`). */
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
  },
  { key: 'suites', section: 'Filter', label: 'Suite', kind: 'list', note: 'One --suite=<name> per tag; type a name and press Enter' },
  {
    key: 'groups',
    section: 'Filter',
    label: 'Group',
    kind: 'list',
    note: 'One --group=<name> per tag; names come from the #[Group] attributes of the project',
    offersGroups: true,
  },
  {
    key: 'excludeGroups',
    section: 'Filter',
    label: 'Exclude group',
    kind: 'list',
    note: 'One --group=!<name> per tag: the CLI reads the ! prefix as an exclusion',
    offersGroups: true,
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
