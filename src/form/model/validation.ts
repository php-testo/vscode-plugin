import { profileNameProblem } from '../../testo/profiles';
import { isInfectionThreads } from '../../testo/infection/settings';
import type { Draft, EnvRow, FieldValue, ProfileDraft } from './drafts';
import { FIELDS, isFilterKey, type FieldKey, type SettingKey } from './fields';

/** A field of the form: a field of the table, or a named profile's Name and Kinds in the header. */
export type FormFieldKey = FieldKey | 'name' | 'kinds';

/** An invalid field and its reason; while there is one, Save and Run are disabled (criterion 17). */
export interface FieldError {
  readonly entryId: string;
  readonly key: FormFieldKey;
  readonly reason: string;
}

/** Every invalid field of [drafts] (criterion 17). */
export function validate(drafts: readonly Draft[]): FieldError[] {
  const errors: FieldError[] = [];
  const profiles = drafts.filter((draft): draft is ProfileDraft => draft.kind === 'profile');
  for (const draft of drafts) {
    if (draft.kind === 'profile') {
      errors.push(...profileErrors(draft, profiles));
    }
    const values: Readonly<Partial<Record<SettingKey, FieldValue>>> = draft.kind === 'folder' ? draft.values : draft.settings;
    const envProblem = values.env === undefined ? undefined : envRowsProblem(values.env);
    if (envProblem !== undefined) {
      errors.push({ entryId: draft.id, key: 'env', reason: envProblem });
    }
    const threads = values['infection.threads'];
    if (typeof threads === 'string' && !isInfectionThreads(threads)) {
      errors.push({ entryId: draft.id, key: 'infection.threads', reason: 'Threads is empty, max or a whole number from 1.' });
    }
    errors.push(...closedListErrors(draft.id, values));
  }
  return errors;
}

function profileErrors(draft: ProfileDraft, profiles: readonly ProfileDraft[]): FieldError[] {
  const errors: FieldError[] = [];
  const name = draft.name.trim();
  const problem = profileNameProblem(name);
  if (problem !== undefined) {
    errors.push({ entryId: draft.id, key: 'name', reason: problem === 'it has no name' ? 'A profile needs a name.' : `${capital(problem)}.` });
  } else if (profiles.some((other) => other.id !== draft.id && other.name.trim() === name)) {
    errors.push({ entryId: draft.id, key: 'name', reason: 'Another profile has this name.' });
  }
  if (draft.kinds.length === 0) {
    errors.push({ entryId: draft.id, key: 'kinds', reason: 'A profile needs at least one kind.' });
  }
  return errors;
}

/** A list that takes only its field's options, such as the coverage formats, names the first value it does not take. */
function closedListErrors(entryId: string, values: Readonly<Partial<Record<SettingKey, FieldValue>>>): FieldError[] {
  const errors: FieldError[] = [];
  for (const field of FIELDS) {
    const key = field.key;
    const options = field.options;
    if (isFilterKey(key) || field.kind !== 'list' || options === undefined) {
      continue;
    }
    const value = values[key];
    if (!Array.isArray(value)) {
      continue;
    }
    const unknown = (value as readonly string[]).find((item) => !options.includes(item));
    if (unknown !== undefined) {
      errors.push({ entryId, key: field.key, reason: `${unknown} is not one of ${options.join(', ')}.` });
    }
  }
  return errors;
}

function envRowsProblem(value: FieldValue): string | undefined {
  const rows = value as readonly EnvRow[];
  if (rows.some((row) => row.name.trim() === '')) {
    return 'A variable needs a name.';
  }
  const repeated = rows.find((row, index) => rows.findIndex((other) => other.name === row.name) !== index);
  return repeated === undefined ? undefined : `${repeated.name} is set twice.`;
}

function capital(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}
