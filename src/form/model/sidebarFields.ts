import { COVERAGE_ENGINE_LABELS, COVERAGE_ENGINES, COVERAGE_LEVELS } from '../../coverage/settings';
import { fieldOf, type FilterKey, type SettingKey } from './fields';

/** The editor switches of the Settings view, which the run configuration form does not hold (spec S13, criterion 3). */
export type EditorKey = 'codeLens.run' | 'codeLens.history' | 'codeLens.coveringTests' | 'decorations.testFiles';

/** The keys the Settings view of the Testo sidebar edits (spec S14, criterion 20; S13, criterion 3). */
export type SidebarKey = Extract<SettingKey, 'php' | 'config' | 'coverage.engine' | 'coverage.level'> | FilterKey | EditorKey;

/** How a row edits its value: the PHP combo box, a path with «Browse…», a text, a choice, a list of entries or a checkbox. */
export type SidebarControl = 'php' | 'file' | 'text' | 'choice' | 'list' | 'checkbox';

/** A heading rows sit under; the run settings, which come first, have none. */
export type SidebarSection = 'Filter' | 'Editor';

/** A value a row shows or the view posts: a text, on or off, or the entries of a filter list. */
export type SidebarValue = string | boolean | readonly string[];

/** One entry of a combo box or a choice, or a name a list offers. */
export interface SidebarChoice {
  readonly value: string;
  readonly label: string;
}

/** One field of the Settings view. */
export interface SidebarField {
  readonly key: SidebarKey;
  readonly label: string;
  /** A codicon name, without `codicon-`. */
  readonly icon: string;
  readonly control: SidebarControl;
  /** The S11 form's flag hint (`S11:` criterion 13), or what an editor switch shows, as the row's tooltip. */
  readonly hint: string;
  readonly section?: SidebarSection;
}

/** A row as the view draws it: its field, the value shown, the choices it offers and why the last edit was refused. */
export interface SidebarRow extends SidebarField {
  readonly value: SidebarValue;
  readonly choices?: readonly SidebarChoice[];
  readonly problem?: string;
}

/** A row as the page of a folder's settings draws it: the Settings view's, or «Infection Options»' (spec S17). */
export interface FieldRow<K extends string = string> {
  readonly key: K;
  readonly label: string;
  readonly icon: string;
  readonly control: SidebarControl;
  readonly hint: string;
  readonly section?: string;
  readonly value: SidebarValue;
  readonly choices?: readonly SidebarChoice[];
  readonly problem?: string;
  readonly disabled?: true;
}

/** An edit the view refused: the text typed and the reason, kept until the field is edited again (`S12:` criterion 22). */
export interface SidebarProblem {
  readonly typed: SidebarValue;
  readonly reason: string;
}

/** The interpreter of the preset shown, by IDEA's name and the path `testo.phpInterpreters` maps it to (criterion 21). */
export interface ShownPreset {
  readonly interpreterName: string | undefined;
  readonly interpreterPath: string | undefined;
}

/** What one folder's rows are made of. */
export interface SidebarInput {
  /** The preset's values while one is shown, else what `get` returns for the folder; `php` is the folder's either way. */
  readonly values: Readonly<Partial<Record<SidebarKey, unknown>>>;
  /** The PHP a run of the folder uses when `testo.php` is empty; undefined when none was found. */
  readonly detectedPhp: string | undefined;
  /** The PHP paths already typed in the workspace's folders (`S12:` criterion 19). */
  readonly typedPhp: readonly string[];
  readonly problems: Readonly<Partial<Record<SidebarKey, SidebarProblem>>>;
  /** The `#[Group]` names of the test tree (criterion 22). */
  readonly groups: readonly string[];
  /** The suite names of the folder's Testo config (spec S20, criterion 6). */
  readonly suites: readonly string[];
  /** The types of the folder's discovered tests, such as `rector-fixture` (spec S20, criterion 7). */
  readonly types: readonly string[];
  /** The preset shown; undefined while «Default» is shown. */
  readonly preset?: ShownPreset;
}

/** The value of the combo box's «Browse…» entry: it asks for a file instead of setting a value. */
export const BROWSE = '\u0000browse';

/** What the Filter heading says while «Default» is shown (spec S20, criterion 1). */
export const FILTER_NOTE = 'Applies when the whole folder runs';

/** The test types Testo documents, which Types offers first (spec S20, criterion 7). */
const DOCUMENTED_TYPES: readonly string[] = ['test', 'inline', 'bench'];

const LEVEL_LABELS: Readonly<Record<string, string>> = { auto: 'Auto', line: 'Line', branch: 'Branch', path: 'Path' };

function field(key: Exclude<SidebarKey, EditorKey>, label: string, icon: string, control: SidebarControl, section?: 'Filter'): SidebarField {
  return { key, label, icon, control, hint: fieldOf(key).note, ...(section === undefined ? {} : { section }) };
}

const EDITOR_KEYS: ReadonlySet<SidebarKey> = new Set<EditorKey>(['codeLens.run', 'codeLens.history', 'codeLens.coveringTests', 'decorations.testFiles']);

/** Whether [key] is an editor switch, which has no field in the run configuration form. */
export function isEditorKey(key: SidebarKey): key is EditorKey {
  return EDITOR_KEYS.has(key);
}

function editorSwitch(key: EditorKey, label: string, icon: string, hint: string): SidebarField {
  return { key, label, icon, control: 'checkbox', hint, section: 'Editor' };
}

/** The fields in the order the view shows them (criterion 20). */
export const SIDEBAR_FIELDS: readonly SidebarField[] = [
  field('php', 'PHP interpreter', 'terminal', 'php'),
  field('config', 'Configuration file', 'gear', 'file'),
  field('coverage.engine', 'Coverage engine', 'dashboard', 'choice'),
  field('coverage.level', 'Coverage level', 'layers', 'choice'),
  field('types', 'Types', 'symbol-class', 'list', 'Filter'),
  field('suites', 'Suites', 'folder-library', 'list', 'Filter'),
  field('groups', 'Groups', 'tag', 'list', 'Filter'),
  field('excludeGroups', 'Exclude groups', 'exclude', 'list', 'Filter'),
  editorSwitch('codeLens.run', 'Run lenses', 'play', '«Run group …», «Run suite …» and «Run all» above groups and suite configs'),
  editorSwitch('codeLens.history', 'Show history lens', 'history', '«Show history» above each test an archived run holds'),
  editorSwitch('codeLens.coveringTests', 'Covering tests lens', 'checklist', '«N covering tests» above code the shown coverage run covered'),
  editorSwitch('decorations.testFiles', 'Test file badge', 'tag', 'The «T» badge on Testo test files in the Explorer'),
];

/** The rows of one folder. */
export function sidebarRows(input: SidebarInput): SidebarRow[] {
  return SIDEBAR_FIELDS.map((spec): SidebarRow => {
    const target = sidebarWriteTarget(spec.key, input.preset);
    // A field whose edit waits in the preset shows its value, not an edit refused on «Default».
    const problem = target === 'preset' ? undefined : input.problems[spec.key];
    // A preset's interpreter name is shown by the «<name> → …» entry, whose value is empty (criterion 21).
    const shown = target === 'interpreter' ? '' : shownValue(spec, input.values[spec.key]);
    const choices = choicesOf(spec, input);
    return {
      ...spec,
      value: problem?.typed ?? shown,
      ...(choices === undefined ? {} : { choices }),
      ...(problem === undefined ? {} : { problem: problem.reason }),
    };
  });
}

/** What each heading says under it while [preset] is shown, or «Default» when undefined (spec S20, criterion 1). */
export function sidebarNotes(preset: ShownPreset | undefined): Partial<Record<SidebarSection, string>> {
  return preset === undefined ? { Filter: FILTER_NOTE } : {};
}

const FILTER_SETTINGS: Readonly<Record<FilterKey, string>> = {
  types: 'filter.types',
  suites: 'filter.suites',
  groups: 'filter.groups',
  excludeGroups: 'filter.excludeGroups',
};

/** The `testo.` setting, without the prefix, that a field of «Default» reads and writes: a filter's is `filter.<key>` (spec S20, criterion 1). */
export function sidebarSettingKey(key: SidebarKey): string {
  return Object.hasOwn(FILTER_SETTINGS, key) ? FILTER_SETTINGS[key as FilterKey] : key;
}

/** Where an edit of a field goes: the folder settings, the interpreter map or the edits of the shown preset. */
export type SidebarWriteTarget = 'setting' | 'interpreter' | 'preset';

/**
 * Where an edit of [key] goes while [preset] is shown, or «Default» when undefined: the folder settings on «Default»,
 * filters too (spec S20, criterion 1); a preset's PHP name is mapped, not written to the file (criterion 21); its other
 * run values and its filters wait for Save (criterion 13); the editor switches are always the folder's.
 */
export function sidebarWriteTarget(key: SidebarKey, preset: { readonly interpreterName: string | undefined } | undefined): SidebarWriteTarget {
  if (isEditorKey(key) || preset === undefined) {
    return 'setting';
  }
  if (key === 'php') {
    return preset.interpreterName === undefined ? 'setting' : 'interpreter';
  }
  return 'preset';
}

function shownValue(spec: SidebarField, value: unknown): SidebarValue {
  switch (spec.control) {
    case 'checkbox':
      return value === true;
    case 'list':
      return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : [];
    default:
      return typeof value === 'string' ? value : '';
  }
}

function choicesOf(spec: SidebarField, input: SidebarInput): SidebarChoice[] | undefined {
  switch (spec.key) {
    case 'coverage.engine':
      // A preset holds Xdebug, PCOV, Turbocov or an engine of its own such as PHPDBG; PhpStorm has no «None» (criterion 6).
      return withCurrent(
        COVERAGE_ENGINES.filter((engine) => input.preset === undefined || engine !== 'none').map((engine) => ({ value: engine, label: COVERAGE_ENGINE_LABELS[engine] })),
        input.values[spec.key],
      );
    case 'coverage.level':
      return COVERAGE_LEVELS.map((level) => ({ value: level, label: LEVEL_LABELS[level] ?? level }));
    case 'groups':
    case 'excludeGroups':
      return input.groups.map(named);
    case 'suites':
      return input.suites.map(named);
    case 'types':
      return [...new Set([...DOCUMENTED_TYPES, ...input.types])].map(named);
    case 'php':
      return phpChoices(input);
    default:
      return undefined;
  }
}

function named(name: string): SidebarChoice {
  return { value: name, label: name };
}

/** [choices], and [current] after them when it is none of them, such as a preset's `PHPDBG` (criterion 6). */
function withCurrent(choices: SidebarChoice[], current: unknown): SidebarChoice[] {
  return typeof current === 'string' && current !== '' && !choices.some((choice) => choice.value === current)
    ? [...choices, { value: current, label: current }]
    : choices;
}

function phpChoices(input: SidebarInput): SidebarChoice[] {
  // The PHP the folder uses may come from a level no folder holds, such as the user's settings: it is listed too.
  const current = typeof input.values.php === 'string' ? input.values.php.trim() : '';
  const paths = current === '' || input.typedPhp.includes(current) ? input.typedPhp : [...input.typedPhp, current];
  const name = input.preset?.interpreterName;
  if (name !== undefined) {
    // The name is the preset's; a picked path goes to `testo.phpInterpreters` (criterion 21).
    return [
      { value: '', label: `${name} → ${input.preset?.interpreterPath ?? 'pick a PHP'}` },
      ...paths.map((path) => ({ value: path, label: path })),
      { value: BROWSE, label: 'Browse…' },
    ];
  }
  return [
    { value: '', label: `Detected: ${input.detectedPhp ?? 'not found'}` },
    ...paths.map((path) => ({ value: path, label: path })),
    { value: BROWSE, label: 'Browse…' },
  ];
}

/** The PHP paths among [values], `testo.php` as each folder and level holds it: trimmed, once each, in the order met. */
export function typedPhpPaths(values: readonly unknown[]): string[] {
  const paths = values.flatMap((value) => (typeof value === 'string' && value.trim() !== '' ? [value.trim()] : []));
  return [...new Set(paths)];
}
