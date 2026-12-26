import { COVERAGE_ENGINES, COVERAGE_FORMATS, COVERAGE_LEVELS } from '../coverage/settings';
import { INFECTION_SCOPES, isInfectionThreads } from './infection/settings';
import { isRecord, isStringList } from './jsonShape';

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
  (...allowed: readonly string[]): Check =>
  (value) =>
    typeof value === 'string' && allowed.includes(value);

/**
 * The run-time keys and the type of each, as package.json declares them (criterion 1, «Run-time keys»);
 * `pathMappings` entries are checked where the mappings are read (spec S10, criterion 2).
 */
const RUN_TIME_KEYS: Readonly<Record<string, Check>> = {
  php: isString,
  executable: isString,
  config: isString,
  cwd: isString,
  runnerOptions: isStringList,
  env: (value) => isRecord(value) && Object.values(value).every(isString),
  phpOptions: isStringList,
  'reports.html': isBoolean,
  'reports.junit': isBoolean,
  'coverage.formats': (value) => Array.isArray(value) && value.every(oneOf(...COVERAGE_FORMATS)),
  'coverage.level': oneOf(...COVERAGE_LEVELS),
  'coverage.engine': oneOf(...COVERAGE_ENGINES),
  'coverage.options': isStringList,
  'coverage.turbocovPaths': isStringList,
  'infection.scope': oneOf(...INFECTION_SCOPES),
  'infection.gitDiffBase': isString,
  'infection.threads': (value) => typeof value === 'string' && isInfectionThreads(value),
  'infection.onlyCoveringTestCases': isBoolean,
  'infection.withUncovered': isBoolean,
  'infection.timeoutsAsEscaped': isBoolean,
  'infection.mutators': isString,
  'infection.staticAnalysisTool': isString,
  'infection.options': isStringList,
  commandPrefix: isStringList,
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
  if (!isRecord(entry)) {
    warnings.push(warning(position, 'it is not an object'));
    return undefined;
  }
  const name = typeof entry['name'] === 'string' ? entry['name'].trim() : '';
  const nameProblem = profileNameProblem(name);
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
    if (isStringList(value)) {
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

/** Why [name], trimmed, cannot name a profile; undefined when it can (criteria 4, 17). */
export function profileNameProblem(name: string): string | undefined {
  return name === ''
    ? 'it has no name'
    : name.endsWith(MUTATION_SUFFIX)
      ? `a name must not end in «${MUTATION_SUFFIX}»`
      : BUILT_IN_NAMES.has(name)
        ? 'a built-in profile has this name'
        : undefined;
}

function readKinds(value: unknown, problems: string[]): ProfileKind[] {
  if (value === undefined) {
    return [...PROFILE_KINDS];
  }
  if (!Array.isArray(value)) {
    problems.push(`kinds must be a list of ${PROFILE_KINDS.join(', ')}`);
    return [...PROFILE_KINDS];
  }
  return value.filter((kind: unknown): kind is ProfileKind => {
    if (PROFILE_KINDS.some((known) => known === kind)) {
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
  if (!isRecord(value)) {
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

/**
 * [profiles] with only the kinds of [runnable], and a warning for each profile left with none (criterion 4): `mutation`
 * is read, but runs only once mutation testing is built.
 */
export function runnableProfiles(profiles: readonly TestoProfile[], runnable: ReadonlySet<ProfileKind>): ProfilesRead {
  const warnings: string[] = [];
  const kept = profiles.map((profile) => ({ ...profile, kinds: profile.kinds.filter((kind) => runnable.has(kind)) }));
  for (const profile of kept) {
    if (profile.kinds.length === 0) {
      warnings.push(warning(profile.name, 'it has no kind this version runs; mutation comes with mutation testing'));
    }
  }
  return { profiles: kept, warnings };
}

/** The named profile [name] a run recorded in `run.json`, while [profiles] still has it (criteria 23, 24). */
export function recordedProfile(name: string | undefined, profiles: readonly TestoProfile[]): TestoProfile | undefined {
  return name === undefined ? undefined : profiles.find((each) => each.name === name);
}

/**
 * The run-time keys a later step of a run [recorded] takes in [folder] (spec S11, criterion 23; spec S14, criterion 12):
 * those of the preset it recorded there as [presetRun] finds it, with why that preset cannot run [kind] (spec S14,
 * criteria 5, 6), else of its named profile among [named]; none once both are gone. A run of a preset's own profile
 * records both: the file keeps the preset when its label changes.
 */
export function recordedRunValues(
  recorded: { readonly profileName?: string; readonly presets?: Readonly<Record<string, string>> },
  folder: string,
  named: readonly TestoProfile[],
  presetRun: (folder: string, relativePath: string) => { readonly profile: TestoProfile; refusal(kind: ProfileKind): string | undefined } | undefined,
  kind: ProfileKind,
): { readonly settings?: Readonly<Record<string, unknown>>; readonly refusal?: string } {
  const file = recorded.presets?.[folder];
  const preset = file === undefined ? undefined : presetRun(folder, file);
  if (preset !== undefined) {
    const refusal = preset.refusal(kind);
    return refusal === undefined ? { settings: preset.profile.settings } : { refusal };
  }
  const profile = recordedProfile(recorded.profileName, named);
  return profile === undefined ? {} : { settings: profile.settings };
}

/** The label of the test run profile of [name] for [kind] (criterion 5). */
export function profileLabel(name: string, kind: ProfileKind): string {
  return kind === 'mutation' ? `${name}${MUTATION_SUFFIX}` : name;
}

/** The kind words of a «Run with Configuration…» entry. */
const KIND_WORDS: Readonly<Record<ProfileKind, string>> = { run: 'Run', debug: 'Debug', coverage: 'Coverage', mutation: 'Mutation' };

/** One entry of «Run with Configuration…»: a named profile in one of its kinds. */
export interface ConfigurationChoice {
  readonly label: string;
  readonly name: string;
  readonly kind: ProfileKind;
}

/** The entries of «Run with Configuration…», «<name> · <Kind>», by profile and then kind (spec S12, criterion 13). */
export function configurationChoices(profiles: readonly TestoProfile[]): ConfigurationChoice[] {
  return profiles.flatMap((profile) =>
    PROFILE_KINDS.filter((kind) => profile.kinds.includes(kind)).map((kind) => ({
      label: `${profile.name} · ${KIND_WORDS[kind]}`,
      name: profile.name,
      kind,
    })),
  );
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

/** Whether [applied] holds the same profiles, in order and with the same values, as [read] (criterion 19). */
export function sameProfiles(applied: readonly TestoProfile[], read: readonly TestoProfile[]): boolean {
  return JSON.stringify(applied) === JSON.stringify(read);
}
