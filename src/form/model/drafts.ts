import { PROFILE_KINDS, readProfiles, type ProfileKind, type ProfileSource } from '../../testo/profiles';
import { fieldOf, SETTING_KEYS, type FilterKey, type SettingKey } from './fields';
import { stringRecord } from '../../testo/jsonShape';

/** The settings level a `testo.env` variable of a wider level comes from (criterion 16). */
export type EnvLevel = 'User' | 'Workspace';

/** A variable of `testo.env` set at a level wider than the folder's own. */
export interface WiderVariable {
  readonly name: string;
  readonly value: string;
  readonly level: EnvLevel;
}

/** What the extension read of one workspace folder. */
export interface FolderSnapshot {
  readonly uri: string;
  readonly name: string;
  /** What `get` returns for the folder, objects merged across levels. */
  readonly values: Readonly<Partial<Record<SettingKey, unknown>>>;
  /** `testo.env` at the level a save writes to (the folder's, or the workspace's in a single-folder workspace). */
  readonly ownEnv: Readonly<Record<string, string>>;
  readonly widerEnv: readonly WiderVariable[];
  /** `testo.filter.*` of the folder (spec S20, Q2); absent: none set. */
  readonly filters?: Readonly<Record<FilterKey, readonly string[]>>;
}

/** The settings the form edits, as read: plain data, so the model needs no `vscode`. */
export interface SettingsSnapshot {
  readonly folders: readonly FolderSnapshot[];
  /** `testo.profiles` from `inspect()`: `globalValue` and `workspaceValue`, as they are. */
  readonly profiles: { readonly user: unknown; readonly workspace: unknown };
}

/** One row of an environment variable field: a name may be empty or repeated while the user types. */
export interface EnvRow {
  readonly name: string;
  readonly value: string;
}

/** A field's value as the form holds it: a string, a list, on or off, or variable rows. */
export type FieldValue = string | readonly string[] | boolean | readonly EnvRow[];

/** The folder defaults of one workspace folder: every field has a value. */
export interface FolderDraft {
  readonly kind: 'folder';
  readonly id: string;
  readonly uri: string;
  readonly name: string;
  readonly values: Readonly<Record<SettingKey, FieldValue>>;
  readonly filters: Readonly<Record<FilterKey, readonly string[]>>;
}

/** A named profile; an unset run-time key is left out of [settings] (criterion 15). */
export interface ProfileDraft {
  readonly kind: 'profile';
  readonly id: string;
  readonly source: ProfileSource;
  /** The entry's index in the list it was read from; undefined for a profile added in the form. */
  readonly rawIndex: number | undefined;
  readonly name: string;
  readonly kinds: readonly ProfileKind[];
  readonly filters: Readonly<Record<FilterKey, readonly string[]>>;
  readonly settings: Readonly<Partial<Record<SettingKey, FieldValue>>>;
}

export type Draft = FolderDraft | ProfileDraft;

export const folderId = (uri: string): string => `folder:${uri}`;

/** The drafts of [snapshot]: the folder defaults, then the valid profiles in the order `readProfiles` gives them. */
export function draftsOf(snapshot: SettingsSnapshot, nextId: () => string): Draft[] {
  const folders = snapshot.folders.map(folderDraft);
  const profiles = readProfiles(snapshot.profiles).profiles.map((profile): ProfileDraft => {
    const raw = snapshot.profiles[profile.source];
    return {
      kind: 'profile',
      id: nextId(),
      source: profile.source,
      rawIndex: rawIndexOf(raw, profile.name),
      name: profile.name,
      kinds: PROFILE_KINDS.filter((kind) => profile.kinds.includes(kind)),
      filters: { types: profile.types, suites: profile.suites, groups: profile.groups, excludeGroups: profile.excludeGroups },
      settings: Object.fromEntries(
        SETTING_KEYS.filter((key) => Object.hasOwn(profile.settings, key)).map((key) => [key, toFieldValue(key, profile.settings[key])]),
      ),
    };
  });
  return [...folders, ...profiles];
}

function folderDraft(folder: FolderSnapshot): FolderDraft {
  const values = Object.fromEntries(
    SETTING_KEYS.map((key) => [key, key === 'env' ? envRows(folder.ownEnv) : toFieldValue(key, folder.values[key])]),
  ) as Record<SettingKey, FieldValue>;
  const filters = folder.filters ?? { types: [], suites: [], groups: [], excludeGroups: [] };
  return { kind: 'folder', id: folderId(folder.uri), uri: folder.uri, name: folder.name, values, filters };
}

/** The first entry of [raw] with [name]: the one `readProfiles` kept. */
function rawIndexOf(raw: unknown, name: string): number | undefined {
  if (!Array.isArray(raw)) {
    return undefined;
  }
  const index = raw.findIndex(
    (entry: unknown) => typeof entry === 'object' && entry !== null && typeof (entry as Record<string, unknown>)['name'] === 'string'
      && ((entry as Record<string, unknown>)['name'] as string).trim() === name,
  );
  return index < 0 ? undefined : index;
}

/** A setting's value in the shape of its field, falling back to an empty one for a value of the wrong type. */
export function toFieldValue(key: SettingKey, value: unknown): FieldValue {
  switch (fieldOf(key).kind) {
    case 'list':
      return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : [];
    case 'boolean':
      return value === true;
    case 'env':
      return typeof value === 'object' && value !== null && !Array.isArray(value)
        ? envRows(Object.fromEntries(Object.entries(value).filter((entry): entry is [string, string] => typeof entry[1] === 'string')))
        : [];
    default:
      return typeof value === 'string' ? value : '';
  }
}

/** A field's value as a setting stores it: variable rows become an object. */
export function toSettingValue(key: SettingKey, value: FieldValue): unknown {
  if (key === 'env' && Array.isArray(value)) {
    return Object.fromEntries((value as readonly EnvRow[]).map((row) => [row.name, row.value]));
  }
  return value;
}

function envRows(env: Readonly<Record<string, string>>): EnvRow[] {
  return Object.entries(env).map(([name, value]) => ({ name, value }));
}

/** «Unnamed», «Unnamed 2»… for an added profile, or «<name> copy», «<name> copy 2»… for a duplicate (criterion 18). */
export function newProfileName(taken: readonly string[], copyOf?: string): string {
  const base = copyOf === undefined ? 'Unnamed' : `${copyOf} copy`;
  const names = new Set(taken);
  if (!names.has(base)) {
    return base;
  }
  let number = 2;
  while (names.has(`${base} ${String(number)}`)) {
    number += 1;
  }
  return `${base} ${String(number)}`;
}

/** The values of `testo.env` at each level, as `inspect` gives them for a folder. */
export interface EnvLevels {
  readonly globalValue?: unknown;
  readonly workspaceValue?: unknown;
  readonly workspaceFolderValue?: unknown;
}

/**
 * A folder's own variables, the level a save writes (the folder's in a multi-root workspace, else the workspace's), and
 * those of the wider levels, a narrower one hiding a wider one of its name (criterion 15).
 */
export function folderEnv(levels: EnvLevels, multiRoot: boolean): Pick<FolderSnapshot, 'ownEnv' | 'widerEnv'> {
  const wider: [EnvLevel, unknown][] = multiRoot
    ? [['User', levels.globalValue], ['Workspace', levels.workspaceValue]]
    : [['User', levels.globalValue]];
  const variables = new Map<string, WiderVariable>();
  for (const [level, value] of wider) {
    for (const [name, variable] of Object.entries(stringRecord(value))) {
      variables.set(name, { name, value: variable, level });
    }
  }
  return { ownEnv: stringRecord(multiRoot ? levels.workspaceFolderValue : levels.workspaceValue), widerEnv: [...variables.values()] };
}

/** The level a save writes a folder's keys to (criterion 16): the folder's in a multi-root workspace, else the workspace's. */
export function folderWriteLevel(multiRoot: boolean): 'workspaceFolder' | 'workspace' {
  return multiRoot ? 'workspaceFolder' : 'workspace';
}
