import { isRecord } from '../jsonShape';
import type { ProfileKind, TestoProfile } from '../profiles';

/**
 * Whether a built-in run of [request] runs each folder whole (criterion 12a): Run All, with or without excluded tests;
 * a run of chosen items or a CodeLens [scope] is not, whatever files it holds.
 */
export function wholeFolderRun(request: { readonly include?: readonly unknown[] | undefined; readonly exclude?: readonly unknown[] | undefined }, scope = false): boolean {
  return !scope && request.include === undefined;
}

/** A folder's active preset as a run takes it: its profile, and why a run of a kind must stop before it starts. */
export interface ActivePresetRun {
  readonly profile: TestoProfile;
  /** The preset file, relative to its folder: what a run records (criterion 12). */
  readonly relativePath: string;
  refusal(kind: ProfileKind): string | undefined;
}

/**
 * The profile of each of [folders] that has an active preset by [presetOf] (criteria 12, 12a), with its filter only on a
 * [whole] run, and its file; and why the first such preset cannot run [kind] (criteria 5, 6). A [named] profile's run (a
 * preset's own, which checked the refusal before it started) takes only the files, to record (#646).
 */
export function presetProfiles<F>(
  folders: Iterable<F>,
  kind: ProfileKind,
  whole: boolean,
  presetOf: (folder: F) => ActivePresetRun | undefined,
  named = false,
): { readonly profiles: Map<F, TestoProfile>; readonly files: Map<F, string>; readonly refusal: string | undefined } {
  const profiles = new Map<F, TestoProfile>();
  const files = new Map<F, string>();
  let refusal: string | undefined;
  for (const folder of folders) {
    const active = presetOf(folder);
    if (active === undefined) {
      continue;
    }
    files.set(folder, active.relativePath);
    if (!named) {
      profiles.set(folder, builtInRunProfile(active.profile, whole));
      refusal ??= active.refusal(kind);
    }
  }
  return { profiles, files, refusal };
}

/**
 * The preset that [recorded] names for [folder] among [presets], by folder and file, so a new label does not lose it
 * (criterion 12); undefined when the run recorded none there or the file is gone.
 */
export function recordedPreset<P extends { readonly folder: string; readonly relativePath: string }>(
  recorded: Readonly<Record<string, string>> | undefined,
  folder: string,
  presets: readonly P[],
): P | undefined {
  const file = recorded?.[folder];
  return file === undefined ? undefined : presets.find((preset) => preset.folder === folder && preset.relativePath === file);
}

/** The profile a built-in run takes from a folder's active preset (criteria 12, 12a): its filter only on a whole-folder run. */
export function builtInRunProfile(preset: TestoProfile, wholeFolder: boolean): TestoProfile {
  return wholeFolder ? preset : { ...preset, types: [], suites: [], groups: [], excludeGroups: [] };
}

/** A filter of a run: Testo types, suites, groups and excluded groups, one entry each. */
export type RunFilter = Pick<TestoProfile, 'types' | 'suites' | 'groups' | 'excludeGroups'>;

/** `testo.filter.*` of a folder by [get] (spec S20, criterion 1), checked: strings only, trimmed, none empty. */
export function readFolderFilter(get: (key: string) => unknown): RunFilter {
  const list = (key: string): string[] => {
    const value = get(`filter.${key}`);
    return Array.isArray(value) ? value.flatMap((entry) => (typeof entry === 'string' && entry.trim() !== '' ? [entry.trim()] : [])) : [];
  };
  return { types: list('types'), suites: list('suites'), groups: list('groups'), excludeGroups: list('excludeGroups') };
}

/**
 * Whether a run sends the folder filters of its folders without an active preset (spec S20, criteria 2, 3): a
 * whole-folder run of a built-in profile; not a run of chosen items, a CodeLens or «Run with Arguments…» [scope], nor a
 * [named] profile's.
 */
export function folderFiltersApply(request: Parameters<typeof wholeFolderRun>[0], scope: boolean, named: boolean): boolean {
  return !named && wholeFolderRun(request, scope);
}

/**
 * The profile a folder's processes run under (spec S20, criteria 2–4): the named profile or active [preset] as it is;
 * else, when [folderFilters] apply, «Default» with the folder's [filter]; else none.
 */
export function runFilterProfile<P extends Pick<TestoProfile, 'name'> & RunFilter>(
  preset: P | undefined,
  folderFilters: boolean,
  filter: RunFilter,
): P | (Pick<TestoProfile, 'name'> & RunFilter) | undefined {
  return preset ?? (folderFilters ? { name: 'Default', ...filter } : undefined);
}

/** The notice of a preset run that left out [count] tests of other folders than [folder] (criterion 8). */
export function foreignTestsNotice(name: string, folder: string, count: number): string {
  return `Testo: preset «${name}» runs only tests of ${folder}; ${String(count)} tests were left out.`;
}

/** The active preset of each folder as `workspaceState` keeps it: the folder's path to the preset file's relative path. */
export type ActivePresets = Readonly<Record<string, string>>;

/** [raw] from `workspaceState`, checked. */
export function readActivePresets(raw: unknown): ActivePresets {
  return isRecord(raw) ? Object.fromEntries(Object.entries(raw).filter((entry): entry is [string, string] => typeof entry[1] === 'string')) : {};
}

/** The preset of [presets] stored as active by its file; undefined is «Default», also when the file is gone (criterion 11). */
export function activePreset<T extends { readonly relativePath: string }>(stored: string | undefined, presets: readonly T[]): T | undefined {
  return stored === undefined ? undefined : presets.find((preset) => preset.relativePath === stored);
}

/** [stored] with [relativePath] as the active preset of [folder]; undefined makes «Default» active there (criterion 11). */
export function withActivePreset(stored: ActivePresets, folder: string, relativePath: string | undefined): ActivePresets {
  const others = Object.entries(stored).filter(([each]) => each !== folder);
  return Object.fromEntries(relativePath === undefined ? others : [...others, [folder, relativePath]]);
}

/**
 * [stored] with «Default» active in each folder of [read] (its path to the relative paths of its preset files) that no
 * longer holds its active preset's file (criterion 11); [stored] itself when nothing changes. A folder not read keeps its
 * entry.
 */
export function activeWithFiles(stored: ActivePresets, read: ReadonlyMap<string, readonly string[]>): ActivePresets {
  const kept = Object.entries(stored).filter(([folder, file]) => read.get(folder)?.includes(file) ?? true);
  return kept.length === Object.keys(stored).length ? stored : Object.fromEntries(kept);
}
