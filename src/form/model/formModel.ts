import { PROFILE_KINDS, type ProfileKind } from '../../testo/profiles';
import { draftsOf, folderId, newProfileName, type Draft, type EnvRow, type FieldValue, type FolderDraft, type ProfileDraft, type SettingsSnapshot, type WiderVariable } from './drafts';
import { FIELDS, SECTIONS, isFilterKey, type FieldKey, type FieldSpec, type FormSection, type SettingKey } from './fields';
import { validate, type FieldError } from './validation';
import { writesOf, type FormWrites } from './writes';
import { emptyOf, fieldView, type FieldView } from './fieldView';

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

/** What Run runs (criterion 19): a folder's built-in Run profile, or a named profile's Run kind. */
export type RunTarget = { readonly kind: 'folder'; readonly uri: string } | { readonly kind: 'profile'; readonly name: string };

/** The form's state: the drafts of the folder defaults and the profiles, their edits, and what a save writes. */
export class FormModel {
  private snapshot: SettingsSnapshot;
  private original: Draft[];
  private drafts: Draft[];
  private selected: string;
  private placeholderFolder: string;
  private outsideChange = false;
  private saveError: string | undefined;
  /** Settings that changed outside the form while it had edits; Reload shows them. */
  private pending: SettingsSnapshot | undefined;
  private groups: readonly string[] = [];
  private ids = 0;

  constructor(snapshot: SettingsSnapshot) {
    this.snapshot = snapshot;
    this.original = draftsOf(snapshot, () => this.nextId());
    this.drafts = this.original;
    this.selected = this.drafts[0]?.id ?? '';
    this.placeholderFolder = snapshot.folders[0]?.uri ?? '';
  }

  /** Shows the named profile [name], or the folder defaults of [folderUri] (criterion 11). */
  show(target: { readonly profile: string } | { readonly folder: string }): void {
    const found = 'profile' in target
      ? this.drafts.find((draft) => draft.kind === 'profile' && draft.name === target.profile)
      : this.drafts.find((draft) => draft.id === folderId(target.folder));
    if (found !== undefined) {
      this.selected = found.id;
    }
    if ('folder' in target && this.snapshot.folders.some((folder) => folder.uri === target.folder)) {
      this.placeholderFolder = target.folder;
    }
  }

  select(id: string): void {
    if (this.drafts.some((draft) => draft.id === id)) {
      this.selected = id;
    }
  }

  chooseFolder(uri: string): void {
    if (this.snapshot.folders.some((folder) => folder.uri === uri)) {
      this.placeholderFolder = uri;
    }
  }

  setGroups(groups: readonly string[]): void {
    this.groups = [...new Set(groups)].sort((a, b) => a.localeCompare(b));
  }

  setName(id: string, name: string): void {
    this.updateProfile(id, (draft) => ({ ...draft, name }));
  }

  setKinds(id: string, kinds: readonly ProfileKind[]): void {
    this.updateProfile(id, (draft) => ({ ...draft, kinds: PROFILE_KINDS.filter((kind) => kinds.includes(kind)) }));
  }

  /**
   * Sets [key] of entry [id]; null unsets it (criterion 15): a profile's run-time key is removed, so is a cleared text,
   * and a folder's or a filter's field becomes empty. A value of another shape than the field's is ignored.
   */
  setField(id: string, key: FieldKey, value: FieldValue | null): void {
    const field = FIELDS.find((candidate) => candidate.key === key);
    if (field === undefined || (value !== null && !fits(field, value))) {
      return;
    }
    const kind = field.kind;
    const clean = value === null ? null : normalise(value);
    this.drafts = this.drafts.map((draft) => {
      if (draft.id !== id) {
        return draft;
      }
      if (isFilterKey(key)) {
        return draft.kind === 'profile' ? { ...draft, filters: { ...draft.filters, [key]: (clean as readonly string[] | null) ?? [] } } : draft;
      }
      if (draft.kind === 'folder') {
        return { ...draft, values: { ...draft.values, [key]: clean ?? emptyOf(kind) } };
      }
      const others = Object.entries(draft.settings).filter(([setting]) => setting !== key);
      const settings = Object.fromEntries(clean === null || clean === '' ? others : [...others, [key, clean]]) as Partial<Record<SettingKey, FieldValue>>;
      return { ...draft, settings };
    });
  }

  /** Adds «Unnamed» (criterion 18), to the workspace list when saved, and shows it. */
  add(): void {
    this.insert({
      kind: 'profile',
      id: this.nextId(),
      source: 'workspace',
      rawIndex: undefined,
      name: newProfileName(this.names()),
      kinds: PROFILE_KINDS,
      filters: { types: [], suites: [], groups: [], excludeGroups: [] },
      settings: {},
    });
  }

  /**
   * Adds a copy of the shown profile as «<name> copy» with all four kinds (criterion 18); from folder defaults, an empty
   * profile named after them, whose unset fields take that folder's values.
   */
  duplicate(): void {
    const shown = this.shown();
    if (shown === undefined) {
      return;
    }
    const base = shown.kind === 'profile' ? shown.name.trim() : `${shown.name} defaults`;
    this.insert({
      kind: 'profile',
      id: this.nextId(),
      source: 'workspace',
      rawIndex: undefined,
      name: newProfileName(this.names(), base),
      kinds: PROFILE_KINDS,
      filters: shown.kind === 'profile' ? shown.filters : { types: [], suites: [], groups: [], excludeGroups: [] },
      settings: shown.kind === 'profile' ? shown.settings : {},
    });
  }

  /** Deletes the shown profile; the folder defaults cannot be deleted. */
  remove(): void {
    const index = this.drafts.findIndex((draft) => draft.id === this.selected && draft.kind === 'profile');
    if (index < 0) {
      return;
    }
    this.drafts = this.drafts.filter((_, at) => at !== index);
    this.selected = (this.drafts[Math.min(index, this.drafts.length - 1)] ?? this.drafts[0])?.id ?? '';
  }

  errors(): FieldError[] {
    return validate(this.drafts);
  }

  isDirty(): boolean {
    const writes = this.writes();
    return writes.folders.length > 0 || Object.keys(writes.profiles).length > 0;
  }

  /** Every field is valid, and no profile list changed outside the form since it was read (criteria 16, 17, 21). */
  canSave(): boolean {
    return this.errors().length === 0 && !this.profilesChangedOutside();
  }

  /** A save rewrites each profile list from the one read: after an outside change it would drop that change. */
  private profilesChangedOutside(): boolean {
    return this.pending !== undefined && JSON.stringify(this.pending.profiles) !== JSON.stringify(this.snapshot.profiles);
  }

  /** What a save writes now (criterion 16). */
  writes(): FormWrites {
    return writesOf(this.snapshot, this.original, this.drafts);
  }

  /** The buttons of the question on closing with edits: Save only while every field is valid (criterion 22). */
  closeChoices(): readonly string[] {
    return this.canSave() ? ['Save', "Don't Save", 'Cancel'] : ["Don't Save", 'Cancel'];
  }

  /** A save wrote [snapshot]: the form shows it, the same entry still shown. */
  saved(snapshot: SettingsSnapshot): void {
    this.saveError = undefined;
    this.reset(snapshot);
  }

  /** A write failed: the edits stay (criterion 20). */
  saveFailed(reason: string): void {
    this.saveError = `Could not save the Testo run configurations: ${reason}.`;
  }

  /** Settings changed outside the form: shown at once without edits, else offered by Reload (criterion 21). */
  settingsChanged(snapshot: SettingsSnapshot): void {
    // The settings the form shows: the echo of its own save, or an outside change undone; the edits stay.
    if (JSON.stringify(snapshot) === JSON.stringify(this.snapshot)) {
      this.pending = undefined;
      this.outsideChange = false;
      return;
    }
    if (this.isDirty()) {
      this.outsideChange = true;
      this.pending = snapshot;
    } else {
      this.reset(snapshot);
    }
  }

  /** Drops the edits and shows the settings as they are now. */
  reload(): void {
    this.reset(this.pending ?? this.snapshot);
  }

  /** What Run runs, or why it cannot (criterion 19). */
  runTarget(): RunTarget | { readonly disabled: string } {
    const shown = this.shown();
    if (shown === undefined) {
      return { disabled: 'Nothing to run.' };
    }
    if (this.errors().length > 0) {
      return { disabled: 'Fix the marked fields to run.' };
    }
    if (this.profilesChangedOutside()) {
      return { disabled: 'Reload the settings changed outside the form to run.' };
    }
    if (shown.kind === 'folder') {
      return { kind: 'folder', uri: shown.uri };
    }
    return shown.kinds.includes('run') ? { kind: 'profile', name: shown.name.trim() } : { disabled: `${shown.name.trim()} has no Run kind.` };
  }

  view(): FormView {
    const errors = this.errors();
    const shown = this.shown();
    const folder = this.folderDraft(this.placeholderFolder);
    const widerEnv = this.snapshot.folders.find((candidate) => candidate.uri === this.placeholderFolder)?.widerEnv ?? [];
    const sections = SECTIONS.filter((section) => section !== 'Filter' || shown?.kind === 'profile').map((title) => ({
      title,
      fields: FIELDS.filter((field) => field.section === title).map((field) =>
        fieldView(field, shown, folder, shown?.kind === 'folder' ? this.widerOf(shown.uri) : widerEnv, errors),
      ),
    }));
    const target = this.runTarget();
    const errorOf = (key: string): string | undefined => errors.find((error) => error.entryId === shown?.id && error.key === key)?.reason;
    const nameError = errorOf('name');
    const kindsError = errorOf('kinds');
    const header: HeaderView | undefined = shown?.kind !== 'profile'
      ? undefined
      : {
          name: shown.name,
          kinds: shown.kinds,
          ...(nameError === undefined ? {} : { nameError }),
          ...(kindsError === undefined ? {} : { kindsError }),
          ...(this.snapshot.folders.length > 1
            ? { folders: this.snapshot.folders.map(({ uri, name }) => ({ uri, name })), folder: this.placeholderFolder }
            : {}),
        };
    return {
      entries: this.drafts.map((draft) => ({
        id: draft.id,
        label: draft.name,
        detail: draft.kind === 'folder' ? 'Folder defaults' : draft.source === 'user' ? 'User' : 'Workspace',
        invalid: errors.some((error) => error.entryId === draft.id),
      })),
      selected: this.selected,
      ...(header === undefined ? {} : { header }),
      sections,
      groups: this.groups,
      dirty: this.isDirty(),
      canSave: this.canSave(),
      outsideChange: this.outsideChange,
      ...(this.saveError === undefined ? {} : { saveError: this.saveError }),
      ...('disabled' in target ? { runDisabled: target.disabled } : {}),
    };
  }

  private reset(snapshot: SettingsSnapshot): void {
    const shown = this.shown();
    this.snapshot = snapshot;
    this.pending = undefined;
    this.outsideChange = false;
    this.original = keepIds(this.drafts, draftsOf(snapshot, () => this.nextId()));
    this.drafts = this.original;
    const again = shown === undefined
      ? undefined
      : this.drafts.find((draft) =>
          shown.kind === 'folder' ? draft.id === shown.id : draft.kind === 'profile' && draft.name === shown.name.trim(),
        );
    this.selected = again?.id ?? this.drafts[0]?.id ?? '';
    if (!snapshot.folders.some((folder) => folder.uri === this.placeholderFolder)) {
      this.placeholderFolder = snapshot.folders[0]?.uri ?? '';
    }
  }

  private shown(): Draft | undefined {
    return this.drafts.find((draft) => draft.id === this.selected);
  }

  private folderDraft(uri: string): FolderDraft | undefined {
    return this.drafts.find((draft): draft is FolderDraft => draft.kind === 'folder' && draft.uri === uri);
  }

  private widerOf(uri: string): readonly WiderVariable[] {
    return this.snapshot.folders.find((folder) => folder.uri === uri)?.widerEnv ?? [];
  }

  private names(): string[] {
    return this.drafts.filter((draft) => draft.kind === 'profile').map((draft) => draft.name.trim());
  }

  private insert(draft: ProfileDraft): void {
    this.drafts = [...this.drafts, draft];
    this.selected = draft.id;
  }

  private updateProfile(id: string, change: (draft: ProfileDraft) => ProfileDraft): void {
    this.drafts = this.drafts.map((draft) => (draft.id === id && draft.kind === 'profile' ? change(draft) : draft));
  }

  private nextId(): string {
    this.ids += 1;
    return `profile:${String(this.ids)}`;
  }
}

/** [next] with each profile under the id of the draft in [previous] of the same source and name. */
function keepIds(previous: readonly Draft[], next: readonly Draft[]): Draft[] {
  const free = new Map<string, string>();
  for (const draft of previous) {
    const key = draft.kind === 'profile' ? `${draft.source}\n${draft.name.trim()}` : undefined;
    if (key !== undefined && !free.has(key)) {
      free.set(key, draft.id);
    }
  }
  return next.map((draft) => {
    if (draft.kind !== 'profile') {
      return draft;
    }
    const key = `${draft.source}\n${draft.name}`;
    const id = free.get(key);
    free.delete(key);
    return id === undefined ? draft : { ...draft, id };
  });
}

/** Whether [value] has the shape of a field of [kind]. */
function fits(field: FieldSpec, value: FieldValue): boolean {
  switch (field.kind) {
    case 'choice':
      return typeof value === 'string' && (field.options ?? []).includes(value);
    case 'text':
      return typeof value === 'string';
    case 'boolean':
      return typeof value === 'boolean';
    case 'list':
      return Array.isArray(value) && value.every((item) => typeof item === 'string');
    case 'env':
      return Array.isArray(value) && value.every((item) => typeof item === 'object' && item !== null);
  }
}

/** A list without repeated or blank items (criterion 14); a text trimmed at its ends. */
/** A list without blanks and repeats; a text stays as typed, since the webview redraws from it, and a save trims it. */
function normalise(value: FieldValue): FieldValue {
  if (typeof value === 'string') {
    return value;
  }
  if (Array.isArray(value) && value.every((item) => typeof item === 'string')) {
    return [...new Set((value as readonly string[]).map((item) => item.trim()).filter((item) => item !== ''))];
  }
  return Array.isArray(value) ? (value as readonly EnvRow[]).map((row) => ({ name: row.name.trim(), value: row.value })) : value;
}
