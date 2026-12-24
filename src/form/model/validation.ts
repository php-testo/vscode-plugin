import { profileNameProblem } from '../../testo/profiles';
import type { Draft, EnvRow, FieldValue, ProfileDraft } from './drafts';
import type { FieldKey } from './fields';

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
    const env = draft.kind === 'folder' ? draft.values.env : draft.settings.env;
    const envProblem = env === undefined ? undefined : envRowsProblem(env);
    if (envProblem !== undefined) {
      errors.push({ entryId: draft.id, key: 'env', reason: envProblem });
    }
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
