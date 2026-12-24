import type { ProfileKind } from '../../testo/profiles';
import type { Draft, FolderDraft, SettingsSnapshot, WiderVariable } from './drafts';
import { FIELDS, SECTIONS, type FormSection } from './fields';
import { fieldView, type FieldView } from './fieldView';
import type { FieldError } from './validation';

/** One entry of the form's left list (criterion 12). */
export interface EntryView {
  readonly id: string;
  readonly label: string;
  /** «Folder defaults», or the list a profile comes from: «User» or «Workspace». */
  readonly detail: string;
  readonly invalid: boolean;
}

/** The header of a named profile (criterion 12). */
export interface HeaderView {
  readonly name: string;
  readonly kinds: readonly ProfileKind[];
  readonly nameError?: string;
  readonly kindsError?: string;
  /** In a multi-root workspace: the folders whose values the unset fields can show, and the chosen one. */
  readonly folders?: readonly { readonly uri: string; readonly name: string }[];
  readonly folder?: string;
}

/** Everything the webview draws; the extension host holds the edits (criterion 22). */
export interface FormView {
  readonly entries: readonly EntryView[];
  readonly selected: string;
  readonly header?: HeaderView;
  readonly sections: readonly { readonly title: FormSection; readonly fields: readonly FieldView[] }[];
  /** The `#[Group]` names of the test tree (criterion 14). */
  readonly groups: readonly string[];
  readonly dirty: boolean;
  readonly canSave: boolean;
  /** Settings changed outside the form while it had edits (criterion 21). */
  readonly outsideChange: boolean;
  readonly saveError?: string;
  /** Why Run is disabled; undefined while it is enabled (criteria 17, 19). */
  readonly runDisabled?: string;
}

/** The state of the form [formView] draws. */
export interface ViewState {
  readonly snapshot: SettingsSnapshot;
  readonly drafts: readonly Draft[];
  readonly selected: string;
  /** The folder whose values the unset fields of a profile show. */
  readonly placeholderFolder: string;
  readonly errors: readonly FieldError[];
  readonly groups: readonly string[];
  readonly dirty: boolean;
  readonly canSave: boolean;
  readonly outsideChange: boolean;
  readonly saveError: string | undefined;
  readonly runDisabled: string | undefined;
}

/** What the webview draws for [state] (criteria 12–17, 19, 21). */
export function formView(state: ViewState): FormView {
  const { snapshot, errors } = state;
  const shown = state.drafts.find((draft) => draft.id === state.selected);
  const folder = state.drafts.find((draft): draft is FolderDraft => draft.kind === 'folder' && draft.uri === state.placeholderFolder);
  const widerOf = (uri: string): readonly WiderVariable[] => snapshot.folders.find((candidate) => candidate.uri === uri)?.widerEnv ?? [];
  const sections = SECTIONS.filter((section) => section !== 'Filter' || shown?.kind === 'profile').map((title) => ({
    title,
    fields: FIELDS.filter((field) => field.section === title).map((field) =>
      fieldView(field, shown, folder, widerOf(shown?.kind === 'folder' ? shown.uri : state.placeholderFolder), errors),
    ),
  }));
  const header = shown?.kind === 'profile' ? headerOf(state, shown.id, shown.name, shown.kinds) : undefined;
  return {
    entries: state.drafts.map((draft) => ({
      id: draft.id,
      label: draft.name,
      detail: draft.kind === 'folder' ? 'Folder defaults' : draft.source === 'user' ? 'User' : 'Workspace',
      invalid: errors.some((error) => error.entryId === draft.id),
    })),
    selected: state.selected,
    ...(header === undefined ? {} : { header }),
    sections,
    groups: state.groups,
    dirty: state.dirty,
    canSave: state.canSave,
    outsideChange: state.outsideChange,
    ...(state.saveError === undefined ? {} : { saveError: state.saveError }),
    ...(state.runDisabled === undefined ? {} : { runDisabled: state.runDisabled }),
  };
}

function headerOf(state: ViewState, id: string, name: string, kinds: readonly ProfileKind[]): HeaderView {
  const errorOf = (key: string): string | undefined => state.errors.find((error) => error.entryId === id && error.key === key)?.reason;
  const nameError = errorOf('name');
  const kindsError = errorOf('kinds');
  const folders = state.snapshot.folders;
  return {
    name,
    kinds,
    ...(nameError === undefined ? {} : { nameError }),
    ...(kindsError === undefined ? {} : { kindsError }),
    ...(folders.length > 1 ? { folders: folders.map(({ uri, name: folderName }) => ({ uri, name: folderName })), folder: state.placeholderFolder } : {}),
  };
}
