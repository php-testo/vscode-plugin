import { INFECTION_SCOPES, isInfectionThreads, type InfectionSettings } from '../../testo/infection/settings';
import { fieldOf, type SettingKey } from './fields';
import type { SidebarChoice, SidebarProblem, SidebarValue } from './sidebarFields';

// The rows of the «Infection Options» view of the Mutations container and what an edit there writes (spec S17,
// criteria 2, 4, 5). IDEA's dropdown of the Mutation cell, plus Git base (`KI:TestoMutationCell.kt:446-475`).

/** The `testo.infection.*` keys the view edits, without `testo.` (criterion 2). */
export type InfectionOptionKey = Extract<
  SettingKey,
  'infection.scope' | 'infection.gitDiffBase' | 'infection.threads' | 'infection.onlyCoveringTestCases' | 'infection.withUncovered' | 'infection.timeoutsAsEscaped'
>;

/** The heading the flags sit under (`B:287`). */
export type InfectionOptionSection = 'Flags';

/** One field of the view. */
export interface InfectionOptionField {
  readonly key: InfectionOptionKey;
  readonly label: string;
  /** A codicon name, without `codicon-`. */
  readonly icon: string;
  readonly control: 'choice' | 'text' | 'checkbox';
  /** The S11 form's note of the field, as the row's tooltip. */
  readonly hint: string;
  readonly section?: InfectionOptionSection;
}

/** A row as the view draws it: its field, the value shown, the choices it offers and why the last edit was refused. */
export interface InfectionOptionRow extends InfectionOptionField {
  readonly value: SidebarValue;
  readonly choices?: readonly SidebarChoice[];
  readonly problem?: string;
  /** Shown but not editable: the values of an active preset (criterion 8). */
  readonly disabled?: true;
}

/** What one folder's rows are made of. */
export interface InfectionOptionsInput {
  /** What `get` returns for the folder, by key. */
  readonly values: Readonly<Partial<Record<InfectionOptionKey, unknown>>>;
  readonly problems: Readonly<Partial<Record<InfectionOptionKey, SidebarProblem>>>;
  /** The folder's active preset, when it is not «Default»: its values apply to the runs (criterion 8). */
  readonly preset?: { readonly name: string; readonly infection: InfectionSettings };
}

/** The `InfectionSettings` field each key of the view stands for. */
const PRESET_FIELDS: Readonly<Record<InfectionOptionKey, keyof InfectionSettings>> = {
  'infection.scope': 'scope',
  'infection.gitDiffBase': 'gitDiffBase',
  'infection.threads': 'threads',
  'infection.onlyCoveringTestCases': 'onlyCoveringTestCases',
  'infection.withUncovered': 'withUncovered',
  'infection.timeoutsAsEscaped': 'timeoutsAsEscaped',
};

const THREADS_RULE = 'Threads is empty, max or a whole number from 1.';

const SCOPE_LABELS: Readonly<Record<string, string>> = {
  covered: 'Files this run covers',
  'git-lines': 'Lines changed in git',
  all: 'Everything infection.json5 names',
};

/** IDEA's threads (`K:launch/TestoRunSelection.kt:96`), by its labels. */
const THREADS: readonly SidebarChoice[] = [
  { value: '', label: 'From infection.json5' },
  { value: 'max', label: 'All cores (max)' },
  ...['1', '2', '4', '8'].map((value) => ({ value, label: value })),
];

function field(key: InfectionOptionKey, label: string, icon: string, control: InfectionOptionField['control'], section?: InfectionOptionSection): InfectionOptionField {
  return { key, label, icon, control, hint: fieldOf(key).note, ...(section === undefined ? {} : { section }) };
}

/** The fields in the order the view shows them (criterion 2). */
export const INFECTION_OPTION_FIELDS: readonly InfectionOptionField[] = [
  field('infection.scope', 'Mutate', 'target', 'choice'),
  field('infection.gitDiffBase', 'Git base', 'git-branch', 'text'),
  field('infection.threads', 'Threads', 'server-process', 'choice'),
  field('infection.onlyCoveringTestCases', '--only-covering-test-cases', 'symbol-boolean', 'checkbox', 'Flags'),
  field('infection.withUncovered', '--with-uncovered', 'symbol-boolean', 'checkbox', 'Flags'),
  field('infection.timeoutsAsEscaped', '--with-timeouts', 'symbol-boolean', 'checkbox', 'Flags'),
];

/** Whether [value] is a key the view edits. */
export function isInfectionOptionKey(value: unknown): value is InfectionOptionKey {
  return INFECTION_OPTION_FIELDS.some((each) => each.key === value);
}

/** The rows of one folder: its settings, or its active preset's values, disabled (criterion 8). */
export function infectionOptionRows(input: InfectionOptionsInput): InfectionOptionRow[] {
  const preset = input.preset;
  return INFECTION_OPTION_FIELDS.map((spec): InfectionOptionRow => {
    if (preset !== undefined) {
      const value = preset.infection[PRESET_FIELDS[spec.key]];
      const choices = choicesOf(spec.key, value);
      return { ...spec, value: shownValue(spec, value), ...(choices === undefined ? {} : { choices }), disabled: true };
    }
    const value = input.values[spec.key];
    const choices = choicesOf(spec.key, value);
    const problem = input.problems[spec.key]?.reason ?? ignored(spec.key, value);
    return {
      ...spec,
      value: input.problems[spec.key]?.typed ?? shownValue(spec, value),
      ...(choices === undefined ? {} : { choices }),
      ...(problem === undefined ? {} : { problem }),
    };
  });
}

/** The note above the rows while a preset is active (criterion 8). */
export function infectionOptionsNote(input: InfectionOptionsInput): string | undefined {
  return input.preset === undefined ? undefined : `Preset «${input.preset.name}» is active: its Infection options apply. Edit them in Settings.`;
}

/** Why the run does not use the folder's [value] of [key]: a threads value the reader drops, a number too (`readInfectionSettings`). */
function ignored(key: InfectionOptionKey, value: unknown): string | undefined {
  if (key !== 'infection.threads' || value === undefined || (typeof value === 'string' && isInfectionThreads(value))) {
    return undefined;
  }
  return `The run ignores «${typeof value === 'string' ? value : JSON.stringify(value)}»: ${THREADS_RULE}`;
}

function shownValue(spec: InfectionOptionField, value: unknown): SidebarValue {
  if (spec.control === 'checkbox') {
    return value === true;
  }
  if (spec.key === 'infection.scope') {
    // A scope Infection does not take runs as the default one (`S9:` criterion 8).
    return typeof value === 'string' && INFECTION_SCOPES.includes(value) ? value : 'covered';
  }
  return typeof value === 'string' ? value : '';
}

function choicesOf(key: InfectionOptionKey, value: unknown): SidebarChoice[] | undefined {
  switch (key) {
    case 'infection.scope':
      return INFECTION_SCOPES.map((scope) => ({ value: scope, label: SCOPE_LABELS[scope] ?? scope }));
    case 'infection.threads':
      // The folder's value when it is none of IDEA's, such as 16 (criterion 2).
      return typeof value === 'string' && !THREADS.some((choice) => choice.value === value) ? [...THREADS, { value, label: value }] : [...THREADS];
    default:
      return undefined;
  }
}

/** What an edit of [key] to [raw] writes: a value (undefined removes the key), or why it writes nothing (criteria 4, 5). */
export function infectionOptionEdit(key: InfectionOptionKey, raw: SidebarValue): { readonly value: unknown } | { readonly reason: string } {
  const spec = INFECTION_OPTION_FIELDS.find((candidate) => candidate.key === key);
  if (spec === undefined) {
    return { reason: `${key} is not a field of this view.` };
  }
  if (spec.control === 'checkbox') {
    return typeof raw === 'boolean' ? { value: raw } : { reason: `${spec.label} takes on or off.` };
  }
  if (typeof raw !== 'string') {
    return { reason: `${spec.label} takes a text.` };
  }
  const text = raw.trim();
  switch (key) {
    case 'infection.scope':
      return INFECTION_SCOPES.includes(text) ? { value: text } : { reason: `${text} is not one of ${INFECTION_SCOPES.join(', ')}.` };
    case 'infection.threads':
      // «From infection.json5» is the empty value, which wins over a value of the workspace.
      return isInfectionThreads(text) ? { value: text } : { reason: THREADS_RULE };
    default:
      return { value: text === '' ? undefined : text };
  }
}
