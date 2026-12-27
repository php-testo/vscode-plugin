import type { Draft, EnvRow, FieldValue, FolderDraft, WiderVariable } from './drafts';
import { isFilterKey, type FieldKey, type FieldKind, type FieldSpec, type OfferedNames } from './fields';
import type { FieldError } from './validation';

/** A variable the field shows but does not hold: from a wider settings level, or a profile's folder (criteria 15, 16). */
export interface InheritedVariable {
  readonly name: string;
  readonly value: string;
  /** «User», «Workspace», or «Folder» for the folder defaults a profile inherits. */
  readonly level: string;
}

/** One field as the webview draws it. */
export interface FieldView {
  readonly key: FieldKey;
  readonly label: string;
  readonly kind: FieldKind;
  readonly note: string;
  /** null while a profile's field is unset: it shows [placeholder], greyed (criterion 15). */
  readonly value: FieldValue | null;
  readonly placeholder?: FieldValue;
  /** A profile's run-time key can be unset («inherit»); a folder's and a filter's cannot. */
  readonly inheritable: boolean;
  /** The names the list offers besides typed text. */
  readonly offers?: OfferedNames;
  /** A choice's values, or the only values a list takes. */
  readonly options?: readonly string[];
  readonly optionLabels?: Readonly<Record<string, string>>;
  readonly inherited?: readonly InheritedVariable[];
  readonly error?: string;
}

/**
 * [field] of the [shown] entry: a folder's own value, or a profile's value with [folder]'s value as the placeholder of an
 * unset field. [wider] are the `testo.env` variables of the levels wider than the folder's own.
 */
export function fieldView(
  field: FieldSpec,
  shown: Draft | undefined,
  folder: FolderDraft | undefined,
  wider: readonly WiderVariable[],
  errors: readonly FieldError[],
): FieldView {
  const error = errors.find((candidate) => candidate.entryId === shown?.id && candidate.key === field.key)?.reason;
  const base = {
    key: field.key,
    label: field.label,
    kind: field.kind,
    note: field.note,
    ...(field.offers === undefined ? {} : { offers: field.offers }),
    ...(field.options === undefined ? {} : { options: field.options }),
    ...(field.optionLabels === undefined ? {} : { optionLabels: field.optionLabels }),
    ...(error === undefined ? {} : { error }),
  };
  if (shown === undefined || shown.kind === 'folder') {
    const own = shown === undefined ? emptyOf(field.kind) : isFilterKey(field.key) ? shown.filters[field.key] : shown.values[field.key];
    return { ...base, value: own, inheritable: false, ...(field.kind === 'env' ? { inherited: wider } : {}) };
  }
  if (isFilterKey(field.key)) {
    return { ...base, value: shown.filters[field.key], inheritable: false };
  }
  const placeholder = folder?.values[field.key];
  const inherited = field.kind === 'env' ? folderVariables(folder, wider) : undefined;
  return {
    ...base,
    value: shown.settings[field.key] ?? null,
    inheritable: true,
    ...(placeholder === undefined ? {} : { placeholder }),
    ...(inherited === undefined ? {} : { inherited }),
  };
}

/** The variables a profile inherits from [folder]: the wider levels', then the folder's own over them. */
function folderVariables(folder: FolderDraft | undefined, wider: readonly WiderVariable[]): InheritedVariable[] {
  const own = (folder?.values.env ?? []) as readonly EnvRow[];
  const ownNames = new Set(own.map((row) => row.name));
  return [...wider.filter((variable) => !ownNames.has(variable.name)), ...own.map((row) => ({ ...row, level: 'Folder' }))];
}

/** The value of an empty field of [kind]. */
export function emptyOf(kind: FieldKind): FieldValue {
  return kind === 'text' || kind === 'choice' ? '' : kind === 'boolean' ? false : [];
}
