import { filterOf, type ProcessArguments } from './commandLine';
import { debugEnvironment } from './debugLaunch';
import type { TestLocation } from './locationHint';

/** A kind of run a named profile offers (spec S11, criterion 1). */
export type ProfileKind = 'run' | 'debug' | 'coverage' | 'mutation';

export const PROFILE_KINDS: readonly ProfileKind[] = ['run', 'debug', 'coverage', 'mutation'];

/** The labels of the built-in profiles; no named profile may take one (criterion 4). */
const BUILT_IN_NAMES = new Set(['Run', 'Debug', 'Coverage', 'Mutation']);

const MUTATION_SUFFIX = ' (Mutation)';

/** Which settings list an entry of `testo.profiles` was read from (criterion 5). */
export type ProfileSource = 'user' | 'workspace';

/** One valid entry of `testo.profiles`. */
export interface TestoProfile {
  readonly name: string;
  readonly source: ProfileSource;
  readonly kinds: readonly ProfileKind[];
  readonly types: readonly string[];
  readonly suites: readonly string[];
  readonly groups: readonly string[];
  readonly excludeGroups: readonly string[];
  /** Run-time keys without `testo.`, each with a value of its setting's type. */
  readonly settings: Readonly<Record<string, unknown>>;
}

/** The profiles of both lists, and a warning for each entry, value or key left out (criterion 4). */
export interface ProfilesRead {
  readonly profiles: readonly TestoProfile[];
  readonly warnings: readonly string[];
}

type Check = (value: unknown) => boolean;

const isString: Check = (value) => typeof value === 'string';
const isBoolean: Check = (value) => typeof value === 'boolean';
const oneOf =
  (...allowed: string[]): Check =>
  (value) =>
    typeof value === 'string' && allowed.includes(value);

/**
 * The run-time keys built so far and the type of each (criterion 1, «Run-time keys»). `infection.*` joins with S9;
 * `pathMappings` entries are checked where the mappings are read (spec S10, criterion 2).
 */
const RUN_TIME_KEYS: Readonly<Record<string, Check>> = {
  php: isString,
  executable: isString,
  config: isString,
  cwd: isString,
  runnerOptions: isStrings,
  env: (value) => isObject(value) && Object.values(value).every(isString),
  phpOptions: isStrings,
  'reports.html': isBoolean,
  'reports.junit': isBoolean,
  'coverage.formats': (value) => Array.isArray(value) && value.every(oneOf('cobertura', 'clover', 'coverage-xml')),
  'coverage.level': oneOf('auto', 'line', 'branch', 'path'),
  'coverage.engine': oneOf('xdebug', 'pcov', 'none'),
  'coverage.options': isStrings,
  commandPrefix: isStrings,
  pathMappings: Array.isArray,
};

/**
 * Reads `testo.profiles` from the [user] and [workspace] lists of `inspect()` together (criteria 4, 5): user entries
 * first, a user entry whose name the workspace list has left out.
 */
export function readProfiles(lists: { readonly user: unknown; readonly workspace: unknown }): ProfilesRead {
  const warnings: string[] = [];
  const workspace = readList(lists.workspace, 'workspace', warnings);
  const workspaceNames = new Set(workspace.map((profile) => profile.name));
  const user = readList(lists.user, 'user', warnings).filter((profile) => {
    if (workspaceNames.has(profile.name)) {
      warnings.push(warning(profile.name, 'an entry of the workspace list has this name'));
      return false;
    }
    return true;
  });
  return { profiles: [...user, ...workspace], warnings };
}

function readList(list: unknown, source: ProfileSource, warnings: string[]): TestoProfile[] {
  if (!Array.isArray(list)) {
    return [];
  }
  const profiles: TestoProfile[] = [];
  for (const [index, entry] of list.entries()) {
    const profile = readEntry(entry, `entry ${String(index + 1)}`, source, warnings);
    if (profile === undefined) {
      continue;
    }
    if (profiles.some((earlier) => earlier.name === profile.name)) {
      warnings.push(warning(profile.name, 'an earlier entry has this name'));
      continue;
    }
    profiles.push(profile);
  }
  return profiles;
}

function readEntry(entry: unknown, position: string, source: ProfileSource, warnings: string[]): TestoProfile | undefined {
  if (!isObject(entry)) {
    warnings.push(warning(position, 'it is not an object'));
    return undefined;
  }
  const name = typeof entry['name'] === 'string' ? entry['name'].trim() : '';
  const nameProblem =
    name === ''
      ? 'it has no name'
      : name.endsWith(MUTATION_SUFFIX)
        ? `a name must not end in «${MUTATION_SUFFIX}»`
        : BUILT_IN_NAMES.has(name)
          ? 'a built-in profile has this name'
          : undefined;
  if (nameProblem !== undefined) {
    warnings.push(warning(name === '' ? position : name, nameProblem));
    return undefined;
  }
  const problems: string[] = [];
  const list = (key: string): string[] => {
    const value = entry[key];
    if (value === undefined) {
      return [];
    }
    if (isStrings(value)) {
      return [...value];
    }
    problems.push(`${key} must be a list of strings`);
    return [];
  };
  const profile: TestoProfile = {
    name,
    source,
    kinds: readKinds(entry['kinds'], problems),
    types: list('types'),
    suites: list('suites'),
    groups: list('groups'),
    excludeGroups: list('excludeGroups'),
    settings: readSettings(entry['settings'], problems),
  };
  warnings.push(...problems.map((problem) => warning(name, problem)));
  return profile;
}

function readKinds(value: unknown, problems: string[]): ProfileKind[] {
  if (value === undefined) {
    return [...PROFILE_KINDS];
  }
  if (!Array.isArray(value)) {
    problems.push(`kinds must be a list of ${PROFILE_KINDS.join(', ')}`);
    return [...PROFILE_KINDS];
  }
  return value.filter((kind): kind is ProfileKind => {
    if (PROFILE_KINDS.includes(kind as ProfileKind)) {
      return true;
    }
    problems.push(`unknown kind «${String(kind)}»`);
    return false;
  });
}

function readSettings(value: unknown, problems: string[]): Record<string, unknown> {
  if (value === undefined) {
    return {};
  }
  if (!isObject(value)) {
    problems.push('settings must be an object');
    return {};
  }
  const settings: Record<string, unknown> = {};
  for (const [key, setting] of Object.entries(value)) {
    const check = Object.hasOwn(RUN_TIME_KEYS, key) ? RUN_TIME_KEYS[key] : undefined;
    if (check === undefined) {
      problems.push(`settings.${key} is not a run-time setting`);
    } else if (!check(setting)) {
      problems.push(`settings.${key} has a value of the wrong type`);
    } else {
      settings[key] = setting;
    }
  }
  return settings;
}

function warning(subject: string, reason: string): string {
  return `testo.profiles: ${subject}: ${reason}.`;
}

/** The label of the test run profile of [name] for [kind] (criterion 5). */
export function profileLabel(name: string, kind: ProfileKind): string {
  return kind === 'mutation' ? `${name}${MUTATION_SUFFIX}` : name;
}

/** One test run profile a named profile makes: its name and kind identify it. */
export interface ProfileSlot {
  readonly name: string;
  readonly kind: ProfileKind;
  readonly profile: TestoProfile;
}

/** What a change of `testo.profiles` does to the test run profiles (criterion 6). */
export interface ProfilesDiff {
  readonly remove: readonly ProfileSlot[];
  readonly add: readonly ProfileSlot[];
  /** Slots in both lists, with the new values. */
  readonly keep: readonly ProfileSlot[];
}

/** The slots to dispose, create and keep when [before] becomes [after]; a rename is a removal and a creation. */
export function diffProfiles(before: readonly TestoProfile[], after: readonly TestoProfile[]): ProfilesDiff {
  const slotsOf = (profiles: readonly TestoProfile[]): ProfileSlot[] =>
    profiles.flatMap((profile) => profile.kinds.map((kind) => ({ name: profile.name, kind, profile })));
  const key = (slot: ProfileSlot): string => `${slot.kind}\n${slot.name}`;
  const old = slotsOf(before);
  const next = slotsOf(after);
  const oldKeys = new Set(old.map(key));
  const nextKeys = new Set(next.map(key));
  return {
    remove: old.filter((slot) => !nextKeys.has(key(slot))),
    add: next.filter((slot) => !oldKeys.has(key(slot))),
    keep: next.filter((slot) => oldKeys.has(key(slot))),
  };
}

/** The `--suite` and `--group` arguments of a profile (criterion 8); an excluded group gets one leading `!`. */
export function filterArguments(filter: Pick<TestoProfile, 'suites' | 'groups' | 'excludeGroups'>): string[] {
  return [
    ...filter.suites.flatMap((suite) => ['--suite', suite]),
    ...filter.groups.flatMap((group) => ['--group', group]),
    ...filter.excludeGroups.flatMap((group) => ['--group', group.startsWith('!') ? group : `!${group}`]),
  ];
}

/**
 * The `--type` values of a process under a profile's [types] (criterion 9): all of them for a process without a type of
 * its own; its [own] type when the profile allows it; undefined when the profile leaves the process out.
 */
export function processTypes(types: readonly string[], own: string | undefined): readonly string[] | undefined {
  if (own === undefined) {
    return types;
  }
  const positive = types.filter((type) => !type.startsWith('!'));
  const allowed = (positive.length === 0 || positive.includes(own)) && !types.includes(`!${own}`);
  return allowed ? [own] : undefined;
}

/** The notice for an [item] that profile [name] leaves out by its type (criterion 9). */
export function skippedTypeNotice(item: string, name: string, type: string): string {
  return `Skipped ${item}: profile ${name} leaves out type ${type}.`;
}

/**
 * Reads a run-time key as a run under a profile with [settings] does (criterion 7): the profile's value over the
 * folder's from [folder]; `env` merged by variable name, the profile's winning.
 */
export function profileSettings(folder: (key: string) => unknown, settings: Readonly<Record<string, unknown>>): (key: string) => unknown {
  return (key) => {
    if (!Object.hasOwn(settings, key)) {
      return folder(key);
    }
    const value = settings[key];
    if (key !== 'env') {
      return value;
    }
    const inherited = folder(key);
    return { ...(isObject(inherited) ? inherited : {}), ...(isObject(value) ? value : {}) };
  };
}

/** A process of a run under a profile: its argument parts and the targets it runs. */
export interface ProfiledProcess {
  readonly parts: ProcessArguments;
  readonly targets: readonly TestLocation[];
}

/**
 * The processes of a folder under [profile] (criteria 8–10): each gets the profile's filter and the types of
 * {@link processTypes}; a process the profile leaves out by its type is dropped with a notice per target. Without a
 * profile, or with an empty filter, every process stays as it is.
 */
export function applyProfile(
  processes: readonly ProcessArguments[],
  targetLists: readonly (readonly TestLocation[])[],
  profile: Pick<TestoProfile, 'name' | 'types' | 'suites' | 'groups' | 'excludeGroups'> | undefined,
): { readonly processes: readonly ProfiledProcess[]; readonly skipped: readonly string[] } {
  const kept: ProfiledProcess[] = [];
  const skipped: string[] = [];
  const filter = profile === undefined ? [] : filterArguments(profile);
  for (const [index, parts] of processes.entries()) {
    const targets = targetLists[index] ?? [];
    const own = parts.types?.[0];
    if (profile === undefined) {
      kept.push({ parts, targets });
      continue;
    }
    const types = processTypes(profile.types, own);
    if (types === undefined) {
      skipped.push(...targets.map((target) => skippedTypeNotice(filterOf(target) ?? target.path, profile.name, own ?? '')));
      continue;
    }
    const typed = types.length === 0 ? withoutTypes(parts) : { ...parts, types };
    kept.push({ parts: filter.length === 0 ? typed : { ...typed, filter }, targets });
  }
  return { processes: kept, skipped };
}

type Environment = Readonly<Record<string, string | undefined>>;

/**
 * The whole environment of a process (criterion 3): the [inherited] one, then `testo.env` ([env]), then what the
 * extension sets ([coverage]'s engine variables, or debug's, which also drop `XDEBUG_CONFIG`). Undefined when the child
 * may inherit the extension's own: nothing to add, or a prefix, which passes the variables through `env` instead.
 */
export function processEnvironment(input: {
  readonly inherited: Environment;
  readonly env: Readonly<Record<string, string>>;
  readonly debug: boolean;
  readonly prefixed: boolean;
  readonly namesIgnoreCase: boolean;
  readonly coverage?: (base: Environment) => Environment | undefined;
}): Environment | undefined {
  const base = { ...input.inherited, ...input.env };
  if (input.debug) {
    return debugEnvironment(base, input.namesIgnoreCase);
  }
  if (input.prefixed) {
    return undefined;
  }
  return input.coverage?.(base) ?? (Object.keys(input.env).length === 0 ? undefined : base);
}

function withoutTypes(parts: ProcessArguments): ProcessArguments {
  const copy = { ...parts };
  delete (copy as { types?: readonly string[] }).types;
  return copy;
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isStrings(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((each) => typeof each === 'string');
}
