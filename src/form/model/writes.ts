import { PROFILE_KINDS, type ProfileSource } from '../../testo/profiles';
import { toSettingValue, type Draft, type FieldValue, type FolderDraft, type ProfileDraft, type SettingsSnapshot } from './drafts';
import { SETTING_KEYS, type FilterKey, type SettingKey } from './fields';

/** One folder setting a save writes, a filter as `filter.<key>` (spec S20, Q2); undefined removes it from the level the save writes to. */
export interface FolderWrite {
  readonly uri: string;
  readonly key: SettingKey | `filter.${FilterKey}`;
  readonly value: unknown;
}

/** What a save writes (criterion 16): changed folder keys, and each profile list that changed, whole. */
export interface FormWrites {
  readonly folders: readonly FolderWrite[];
  readonly profiles: Partial<Record<ProfileSource, unknown[]>>;
}

const FILTER_KEYS: readonly FilterKey[] = ['types', 'suites', 'groups', 'excludeGroups'];

/**
 * The writes that turn [original] into [current]. A profile list is rebuilt from its raw value in [snapshot], so the
 * entries the form does not show and the keys the user did not change stay as they were; new profiles go to the
 * workspace list.
 */
export function writesOf(snapshot: SettingsSnapshot, original: readonly Draft[], current: readonly Draft[]): FormWrites {
  const before = new Map(original.map((draft) => [draft.id, draft]));
  const folders = current
    .filter((draft): draft is FolderDraft => draft.kind === 'folder')
    .flatMap((draft) => {
      const old = before.get(draft.id);
      if (old?.kind !== 'folder') {
        return [];
      }
      const settings = SETTING_KEYS.filter((key) => !same(old.values[key], draft.values[key])).map((key): FolderWrite => ({
        uri: draft.uri,
        key,
        value: written(key, draft.values[key]),
      }));
      const filters = FILTER_KEYS.filter((key) => !same(old.filters[key], draft.filters[key])).map((key): FolderWrite => ({
        uri: draft.uri,
        key: `filter.${key}`,
        value: draft.filters[key].length === 0 ? undefined : draft.filters[key],
      }));
      return [...settings, ...filters];
    });
  const profiles: Partial<Record<ProfileSource, unknown[]>> = {};
  for (const source of ['user', 'workspace'] as const) {
    const list = profileList(snapshot.profiles[source], source, original, current);
    if (list !== undefined) {
      profiles[source] = list;
    }
  }
  return { folders, profiles };
}

function profileList(raw: unknown, source: ProfileSource, original: readonly Draft[], current: readonly Draft[]): unknown[] | undefined {
  const ofSource = (drafts: readonly Draft[]): ProfileDraft[] =>
    drafts.filter((draft): draft is ProfileDraft => draft.kind === 'profile' && draft.source === source);
  const before = ofSource(original);
  const after = ofSource(current);
  const kept = new Map(after.map((draft) => [draft.id, draft]));
  // A deleted or renamed profile takes the entries `readProfiles` hid under its old name with it.
  const removed = new Set(
    before
      .filter((draft) => draft.rawIndex !== undefined && kept.get(draft.id)?.name.trim() !== draft.name)
      .flatMap((draft) => entriesNamed(raw, draft.name).filter((index) => index !== draft.rawIndex || !kept.has(draft.id))),
  );
  const patched = new Map<number, unknown>();
  for (const old of before) {
    const now = kept.get(old.id);
    if (now !== undefined && old.rawIndex !== undefined && !sameProfile(old, now)) {
      patched.set(old.rawIndex, patch(Array.isArray(raw) ? (raw[old.rawIndex] as unknown) : undefined, old, now));
    }
  }
  const added = after.filter((draft) => draft.rawIndex === undefined);
  if (removed.size === 0 && patched.size === 0 && added.length === 0) {
    return undefined;
  }
  const entries: unknown[] = Array.isArray(raw) ? raw : [];
  return [
    ...entries.flatMap((entry, index) => (removed.has(index) ? [] : [patched.has(index) ? patched.get(index) : entry])),
    ...added.map((draft) => patch(undefined, undefined, draft)),
  ];
}

/** The indexes of [raw]'s entries named [name]: the one the form shows and the duplicates `readProfiles` hides. */
function entriesNamed(raw: unknown, name: string): number[] {
  if (!Array.isArray(raw)) {
    return [];
  }
  return raw.flatMap((entry: unknown, index) => {
    const entryName = typeof entry === 'object' && entry !== null ? (entry as Record<string, unknown>)['name'] : undefined;
    return typeof entryName === 'string' && entryName.trim() === name ? [index] : [];
  });
}

/** [entry] with the fields [now] changed from [old]: every field of a new entry that is not empty. */
function patch(entry: unknown, old: ProfileDraft | undefined, now: ProfileDraft): Record<string, unknown> {
  const result: Record<string, unknown> = typeof entry === 'object' && entry !== null ? { ...(entry as Record<string, unknown>) } : {};
  if (old?.name !== now.name) {
    result['name'] = now.name.trim();
  }
  if (old === undefined ? now.kinds.length !== PROFILE_KINDS.length : !same(old.kinds, now.kinds)) {
    result['kinds'] = [...now.kinds];
  }
  for (const key of FILTER_KEYS) {
    if (old === undefined ? now.filters[key].length > 0 : !same(old.filters[key], now.filters[key])) {
      setOrDelete(result, key, now.filters[key].length === 0 ? undefined : [...now.filters[key]]);
    }
  }
  const changed = SETTING_KEYS.filter((key) => !same(old?.settings[key], now.settings[key]));
  if (changed.length > 0) {
    const rawSettings = result['settings'];
    const settings: Record<string, unknown> =
      typeof rawSettings === 'object' && rawSettings !== null && !Array.isArray(rawSettings) ? { ...(rawSettings as Record<string, unknown>) } : {};
    for (const key of changed) {
      const value = now.settings[key];
      setOrDelete(settings, key, value === undefined ? undefined : written(key, value));
    }
    setOrDelete(result, 'settings', Object.keys(settings).length === 0 && rawSettings === undefined ? undefined : settings);
  }
  return result;
}

/** What a save writes for [value]: a text trimmed, and removed when nothing is left of it. */
function written(key: SettingKey, value: FieldValue): unknown {
  const trimmed = typeof value === 'string' ? value.trim() : value;
  return trimmed === '' ? undefined : toSettingValue(key, trimmed);
}

/** Sets [key] of [target] to [value] in its place, or removes it when [value] is undefined. */
function setOrDelete(target: Record<string, unknown>, key: string, value: unknown): void {
  if (value === undefined) {
    Reflect.deleteProperty(target, key);
  } else {
    target[key] = value;
  }
}

function sameProfile(a: ProfileDraft, b: ProfileDraft): boolean {
  return (
    a.name === b.name &&
    same(a.kinds, b.kinds) &&
    FILTER_KEYS.every((key) => same(a.filters[key], b.filters[key])) &&
    SETTING_KEYS.every((key) => same(a.settings[key], b.settings[key]))
  );
}

/** Whether two drafts' values hold the same data. */
export function same(a: FieldValue | object | undefined, b: FieldValue | object | undefined): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}
