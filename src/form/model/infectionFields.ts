import { INFECTION_SCOPES, isInfectionThreads } from '../../testo/infection/settings';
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
}

/** What one folder's rows are made of. */
export interface InfectionOptionsInput {
  /** What `get` returns for the folder, by key. */
  readonly values: Readonly<Partial<Record<InfectionOptionKey, unknown>>>;
  readonly problems: Readonly<Partial<Record<InfectionOptionKey, SidebarProblem>>>;
}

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

/** The rows of one folder. */
export function infectionOptionRows(input: InfectionOptionsInput): InfectionOptionRow[] {
  return INFECTION_OPTION_FIELDS.map((spec): InfectionOptionRow => {
    const problem = input.problems[spec.key];
    const value = input.values[spec.key];
    const choices = choicesOf(spec.key, value);
    return {
      ...spec,
      value: problem?.typed ?? shownValue(spec, value),
      ...(choices === undefined ? {} : { choices }),
      ...(problem === undefined ? {} : { problem: problem.reason }),
    };
  });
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
      return isInfectionThreads(text) ? { value: text } : { reason: 'Threads is empty, max or a whole number from 1.' };
    default:
      return { value: text === '' ? undefined : text };
  }
}
