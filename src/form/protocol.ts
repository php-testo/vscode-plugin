import { PROFILE_KINDS, type ProfileKind } from '../testo/profiles';
import type { EnvRow, FieldValue } from './model/drafts';
import { FIELDS, type FieldKey, type FormSection } from './model/fields';
import type { FormView } from './model/formModel';

/** A message from the extension to the form's webview: everything it draws. */
export interface FormHostMessage {
  readonly type: 'view';
  readonly view: FormView;
  /** The section to scroll to once this view is drawn: the form was opened at it (criterion 23). */
  readonly reveal?: FormSection;
}

/** A message from the form's webview: an edit or a button, or `ready` to get the view; the host holds the edits (criterion 22). */
export type FormWebviewMessage =
  | { readonly type: 'ready' | 'add' | 'duplicate' | 'remove' | 'save' | 'run' | 'reload' }
  | { readonly type: 'select'; readonly id: string }
  | { readonly type: 'chooseFolder'; readonly uri: string }
  | { readonly type: 'setName'; readonly id: string; readonly name: string }
  | { readonly type: 'setKinds'; readonly id: string; readonly kinds: readonly ProfileKind[] }
  /** [value] null unsets the field (criterion 15). */
  | { readonly type: 'setField'; readonly id: string; readonly key: FieldKey; readonly value: FieldValue | null };

const BARE = new Set(['ready', 'add', 'duplicate', 'remove', 'save', 'run', 'reload']);

/** The message the webview posted, checked; undefined when it is not one the protocol knows. */
export function parseFormMessage(value: unknown): FormWebviewMessage | undefined {
  if (typeof value !== 'object' || value === null) {
    return undefined;
  }
  const message = value as Record<string, unknown>;
  const type = message['type'];
  const id = message['id'];
  if (typeof type !== 'string') {
    return undefined;
  }
  if (BARE.has(type)) {
    return { type } as FormWebviewMessage;
  }
  switch (type) {
    case 'select':
      return typeof id === 'string' ? { type, id } : undefined;
    case 'chooseFolder': {
      const uri = message['uri'];
      return typeof uri === 'string' ? { type, uri } : undefined;
    }
    case 'setName': {
      const name = message['name'];
      return typeof id === 'string' && typeof name === 'string' ? { type, id, name } : undefined;
    }
    case 'setKinds': {
      const kinds = message['kinds'];
      return typeof id === 'string' && Array.isArray(kinds) && kinds.every((kind) => PROFILE_KINDS.includes(kind as ProfileKind))
        ? { type, id, kinds: kinds as ProfileKind[] }
        : undefined;
    }
    case 'setField': {
      const key = FIELDS.find((field) => field.key === message['key'])?.key;
      const field = message['value'];
      return typeof id === 'string' && key !== undefined && (field === null || isFieldValue(field)) ? { type, id, key, value: field } : undefined;
    }
    default:
      return undefined;
  }
}

function isFieldValue(value: unknown): value is FieldValue {
  if (typeof value === 'string' || typeof value === 'boolean') {
    return true;
  }
  return Array.isArray(value) && (value.every((item) => typeof item === 'string') || value.every(isEnvRow));
}

function isEnvRow(value: unknown): value is EnvRow {
  if (typeof value !== 'object' || value === null) {
    return false;
  }
  const row = value as Record<string, unknown>;
  return typeof row['name'] === 'string' && typeof row['value'] === 'string';
}
