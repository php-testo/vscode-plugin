import { COVERAGE_ENGINES } from '../../coverage/settings';
import { fieldOf, type SettingKey } from './fields';

/** The editor switches of the Settings view, which the run configuration form does not hold (spec S13, criterion 3). */
export type EditorKey = 'codeLens.run' | 'codeLens.history' | 'codeLens.coveringTests' | 'decorations.testFiles';

/** The keys the Settings view of the Testo sidebar edits (spec S12, criterion 19; S13, criterion 3). */
export type SidebarKey =
  | Extract<
      SettingKey,
      'php' | 'phpOptions' | 'executable' | 'config' | 'cwd' | 'runnerOptions' | 'coverage.engine' | 'reports.html' | 'reports.junit'
    >
  | EditorKey;

/** How a row edits its value: the PHP combo box, a line of text, a path with «Browse…», a choice or a checkbox. */
export type SidebarControl = 'php' | 'text' | 'file' | 'choice' | 'checkbox';

/** One entry of a combo box or a choice. */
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
  /** The heading the row sits under; none for the run settings, which come first. */
  readonly section?: 'Editor';
}

/** A row as the view draws it: its field, the value shown, the choices it offers and why the last edit was refused. */
export interface SidebarRow extends SidebarField {
  readonly value: string | boolean;
  readonly choices?: readonly SidebarChoice[];
  readonly problem?: string;
}

/** An edit the view refused: the text typed and the reason, kept until the field is edited again (criterion 22). */
export interface SidebarProblem {
  readonly typed: string | boolean;
  readonly reason: string;
}

/** What one folder's rows are made of. */
export interface SidebarInput {
  /** What `get` returns for the folder. */
  readonly values: Readonly<Partial<Record<SidebarKey, unknown>>>;
  /** The PHP a run of the folder uses when `testo.php` is empty; undefined when none was found. */
  readonly detectedPhp: string | undefined;
  /** The PHP paths already typed in the workspace's folders (criterion 19). */
  readonly typedPhp: readonly string[];
  readonly problems: Readonly<Partial<Record<SidebarKey, SidebarProblem>>>;
}

/** The value of the combo box's «Browse…» entry: it asks for a file instead of setting a value. */
export const BROWSE = '\u0000browse';

const ENGINE_LABELS: Readonly<Record<string, string>> = { xdebug: 'Xdebug', pcov: 'PCOV', none: 'None' };

function field(key: Exclude<SidebarKey, EditorKey>, label: string, icon: string, control: SidebarControl): SidebarField {
  return { key, label, icon, control, hint: fieldOf(key).note };
}

const EDITOR_KEYS: ReadonlySet<SidebarKey> = new Set<EditorKey>(['codeLens.run', 'codeLens.history', 'codeLens.coveringTests', 'decorations.testFiles']);

/** Whether [key] is an editor switch, which has no field in the run configuration form. */
export function isEditorKey(key: SidebarKey): key is EditorKey {
  return EDITOR_KEYS.has(key);
}

function editorSwitch(key: EditorKey, label: string, icon: string, hint: string): SidebarField {
  return { key, label, icon, control: 'checkbox', hint, section: 'Editor' };
}

/** The fields in the order the view shows them (criterion 19). */
export const SIDEBAR_FIELDS: readonly SidebarField[] = [
  field('php', 'PHP interpreter', 'terminal', 'php'),
  field('phpOptions', 'Interpreter options', 'symbol-parameter', 'text'),
  field('executable', 'Testo executable', 'file-code', 'text'),
  field('config', 'Configuration file', 'gear', 'file'),
  field('cwd', 'Working directory', 'folder', 'text'),
  field('runnerOptions', 'Test runner options', 'list-flat', 'text'),
  field('coverage.engine', 'Coverage engine', 'dashboard', 'choice'),
  field('reports.html', 'HTML report', 'globe', 'checkbox'),
  field('reports.junit', 'JUnit report', 'output', 'checkbox'),
  editorSwitch('codeLens.run', 'Run lenses', 'play', '«Run group …», «Run suite …» and «Run all» above groups and suite configs'),
  editorSwitch('codeLens.history', 'Show history lens', 'history', '«Show history» above each test an archived run holds'),
  editorSwitch('codeLens.coveringTests', 'Covering tests lens', 'checklist', '«N covering tests» above code the shown coverage run covered'),
  editorSwitch('decorations.testFiles', 'Test file badge', 'tag', 'The «T» badge on Testo test files in the Explorer'),
];

/** The rows of one folder. */
export function sidebarRows(input: SidebarInput): SidebarRow[] {
  return SIDEBAR_FIELDS.map((spec): SidebarRow => {
    const problem = input.problems[spec.key];
    const shown = shownValue(spec, input.values[spec.key]);
    const choices = choicesOf(spec, input);
    return {
      ...spec,
      value: problem?.typed ?? shown,
      ...(choices === undefined ? {} : { choices }),
      ...(problem === undefined ? {} : { problem: problem.reason }),
    };
  });
}

function shownValue(spec: SidebarField, value: unknown): string | boolean {
  if (spec.control === 'checkbox') {
    return value === true;
  }
  if (Array.isArray(value)) {
    return argumentsText(value.filter((item): item is string => typeof item === 'string'));
  }
  return typeof value === 'string' ? value : '';
}

function choicesOf(spec: SidebarField, input: SidebarInput): SidebarChoice[] | undefined {
  if (spec.key === 'coverage.engine') {
    return COVERAGE_ENGINES.map((engine) => ({ value: engine, label: ENGINE_LABELS[engine] ?? engine }));
  }
  if (spec.control !== 'php') {
    return undefined;
  }
  // The PHP the folder uses may come from a level no folder holds, such as the user's settings: it is listed too.
  const current = typeof input.values.php === 'string' ? input.values.php.trim() : '';
  const paths = current === '' || input.typedPhp.includes(current) ? input.typedPhp : [...input.typedPhp, current];
  return [
    { value: '', label: `Detected: ${input.detectedPhp ?? 'not found'}` },
    ...paths.map((path) => ({ value: path, label: path })),
    { value: BROWSE, label: 'Browse…' },
  ];
}

/** [args] as one line that `splitArguments` reads back as the same list. */
export function argumentsText(args: readonly string[]): string {
  return args
    .map((arg) => {
      if (arg !== '' && !/[\s"']/.test(arg)) {
        return arg;
      }
      return arg.includes('"') ? `'${arg}'` : `"${arg}"`;
    })
    .join(' ');
}

/** The PHP paths among [values], `testo.php` as each folder and level holds it: trimmed, once each, in the order met. */
export function typedPhpPaths(values: readonly unknown[]): string[] {
  const paths = values.flatMap((value) => (typeof value === 'string' && value.trim() !== '' ? [value.trim()] : []));
  return [...new Set(paths)];
}
