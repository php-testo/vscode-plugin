import { filterOf, type ProcessArguments } from './commandLine';
import { debugEnvironment } from './debugLaunch';
import type { TestLocation } from './locationHint';
import type { TestoProfile } from './profiles';
import { stringRecord } from './jsonShape';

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

/** A key of a profile's settings: true makes its `env` replace the folder's (spec S14, criterion 3: a preset's own variables). */
export const ENV_REPLACES = 'envReplaces';

/**
 * Reads a run-time key as a run under a profile with [settings] does (criterion 7): the profile's value over the
 * folder's from [folder]; `env` merged by variable name, the profile's winning, names compared as [namesIgnoreCase] says,
 * unless {@link ENV_REPLACES} is set.
 */
export function profileSettings(
  folder: (key: string) => unknown,
  settings: Readonly<Record<string, unknown>>,
  namesIgnoreCase: boolean,
): (key: string) => unknown {
  return (key) => {
    if (!Object.hasOwn(settings, key)) {
      return folder(key);
    }
    const value = settings[key];
    if (key !== 'env') {
      return value;
    }
    if (settings[ENV_REPLACES] === true) {
      return stringRecord(value);
    }
    return mergeEnvironment(stringRecord(folder(key)), stringRecord(value), namesIgnoreCase);
  };
}

/**
 * The PHP binary a run names (criterion 7): the profile's `php`, else `testo.php` where the user set it; undefined
 * leaves the choice to the lookup of `src/testo/phpBinary.ts`.
 */
export function chosenPhp(profileValue: unknown, userSet: unknown): string | undefined {
  return nonEmpty(profileValue) ?? nonEmpty(userSet);
}

function nonEmpty(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() !== '' ? value.trim() : undefined;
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

/** An environment as `process.env` holds it. */
export type Environment = Readonly<Record<string, string | undefined>>;

/**
 * [base] with every variable of [over] set, a variable of [base] whose name matches one of [over] dropped first;
 * on Windows ([namesIgnoreCase]) names match in any case, so `path` replaces `Path` (criterion 3).
 */
export function mergeEnvironment<T extends string | undefined>(
  base: Readonly<Record<string, T>>,
  over: Readonly<Record<string, string>>,
  namesIgnoreCase: boolean,
): Record<string, T | string> {
  const fold = (name: string): string => (namesIgnoreCase ? name.toUpperCase() : name);
  const replaced = new Set(Object.keys(over).map(fold));
  return { ...Object.fromEntries(Object.entries(base).filter(([name]) => !replaced.has(fold(name)))), ...over };
}

/** What the extension adds to one process for a coverage run (spec S6, criterion 5). */
export interface CoverageLaunch {
  readonly phpArguments: readonly string[];
  /** The child's whole environment, built on {@link baseEnvironment}; absent: nothing to add. */
  readonly environment?: Environment;
  readonly variables: Readonly<Record<string, string>>;
}

/** What one process gets besides its command (criterion 3). */
export interface ProcessLaunch {
  /** PHP's arguments: `testo.phpOptions`, then the extension's own `-d` arguments. */
  readonly phpOptions: readonly string[];
  /** The variables a prefix passes through `env` (spec S10, criterion 11): `testo.env`, then the extension's. */
  readonly variables: Readonly<Record<string, string>>;
  /** The child's whole environment; undefined when it may inherit the extension's own. */
  readonly environment: Environment | undefined;
}

/** The inherited environment with `testo.env` over it: what every process and probe of a folder starts from. */
export function baseEnvironment(inherited: Environment, env: Readonly<Record<string, string>>, namesIgnoreCase: boolean): Environment {
  return mergeEnvironment(inherited, env, namesIgnoreCase);
}

/**
 * The PHP arguments, prefix variables and environment of one process (criterion 3): the inherited environment, then
 * `testo.env`, then what the extension sets: [coverage]'s, or debug's for a run on [debugPort], which also drops
 * `XDEBUG_CONFIG`. Under a prefix the variables go through `env` and the child inherits the extension's environment.
 */
export function processLaunch(input: {
  readonly inherited: Environment;
  readonly env: Readonly<Record<string, string>>;
  readonly phpOptions: readonly string[];
  readonly namesIgnoreCase: boolean;
  readonly prefixed: boolean;
  readonly debugOptions?: readonly string[];
  readonly coverage?: CoverageLaunch;
}): ProcessLaunch {
  const own = input.debugOptions ?? input.coverage?.phpArguments ?? [];
  const variables = mergeEnvironment(input.env, input.coverage?.variables ?? {}, false);
  const base = baseEnvironment(input.inherited, input.env, input.namesIgnoreCase);
  const environment =
    input.debugOptions !== undefined
      ? debugEnvironment(base, input.namesIgnoreCase)
      : input.prefixed
        ? undefined
        : (input.coverage?.environment ?? (Object.keys(input.env).length === 0 ? undefined : base));
  return { phpOptions: [...input.phpOptions, ...own], variables, environment };
}

function withoutTypes(parts: ProcessArguments): ProcessArguments {
  return Object.fromEntries(Object.entries(parts).filter(([key]) => key !== 'types')) as ProcessArguments;
}

