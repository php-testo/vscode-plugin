/** The kinds a `testo` launch configuration can start; `mutation` joins with S9's runner. */
export type LaunchKind = 'run' | 'debug' | 'coverage';

const LAUNCH_KINDS: readonly LaunchKind[] = ['run', 'debug', 'coverage'];

/** A `testo` launch configuration, checked. */
export interface TestoLaunch {
  readonly kind: LaunchKind;
  /** The name of a `testo.profiles` entry; without it the built-in profile of [kind]. */
  readonly profile?: string;
  /** Files and folders whose tests run, as VS Code substituted them; empty: every test of the folder. */
  readonly paths: readonly string[];
}

export type LaunchRead = { readonly ok: true; readonly launch: TestoLaunch } | { readonly ok: false; readonly reason: string };

/** What a launch needs of a `testo.profiles` entry. */
export interface LaunchProfile {
  readonly name: string;
  readonly kinds: readonly string[];
}

/** A launch configuration as VS Code lists it in Run and Debug. */
export interface LaunchEntry {
  readonly type: 'testo';
  readonly request: 'launch';
  readonly name: string;
  readonly kind?: LaunchKind;
  readonly profile?: string;
  readonly paths?: readonly string[];
}

/**
 * Checks a launch configuration of type `testo`. Without a `kind`, F5 debugs; «Run Without Debugging», which sets
 * `noDebug`, runs, also for a `debug` kind.
 */
export function readLaunch(raw: Readonly<Record<string, unknown>>): LaunchRead {
  const named = raw['kind'] ?? 'debug';
  if (!isLaunchKind(named)) {
    return { ok: false, reason: 'kind must be run, debug or coverage' };
  }
  const kind = named === 'debug' && raw['noDebug'] === true ? 'run' : named;
  const profile = raw['profile'];
  if (profile !== undefined && (typeof profile !== 'string' || profile.trim() === '')) {
    return { ok: false, reason: 'profile must be the name of a testo.profiles entry' };
  }
  const paths = raw['paths'] ?? [];
  if (!Array.isArray(paths) || !paths.every((path): path is string => typeof path === 'string' && path.trim() !== '')) {
    return { ok: false, reason: 'paths must be a list of files and folders' };
  }
  return { ok: true, launch: { kind, ...(profile === undefined ? {} : { profile }), paths } };
}

/** Why [launch] cannot run with [profiles], the entries of `testo.profiles`; `undefined` when it can. */
export function profileProblem(launch: TestoLaunch, profiles: readonly LaunchProfile[]): string | undefined {
  if (launch.profile === undefined) {
    return undefined;
  }
  const profile = profiles.find((entry) => entry.name === launch.profile);
  if (profile === undefined) {
    return `testo.profiles has no profile ${launch.profile}`;
  }
  return profile.kinds.includes(launch.kind) ? undefined : `profile ${profile.name} has no ${launch.kind} kind`;
}

/** Why some paths of a launch ran nothing. */
export function noTestsIn(paths: readonly string[]): string {
  return `no Testo tests in ${paths.join(', ')}`;
}

/** How many tests a place of a launch holds: a path it lists, or the folder when it lists none. */
export interface LaunchPlace {
  readonly place: string;
  readonly tests: number;
}

/** What to tell about places without tests: a warning while others run, an error when none holds a test. */
export function emptyPathsNotice(places: readonly LaunchPlace[]): { readonly level: 'warning' | 'error'; readonly reason: string } | undefined {
  const empty = places.filter(({ tests }) => tests === 0).map(({ place }) => place);
  if (empty.length === 0) {
    return undefined;
  }
  return { level: empty.length === places.length ? 'error' : 'warning', reason: noTestsIn(empty) };
}

/** The error message for a launch configuration named [name] that cannot run. */
export function launchError(name: string, reason: string): string {
  return `Testo launch configuration «${name}»: ${reason}.`;
}

/**
 * The configurations Run and Debug offers without a launch.json: every test, the current file, and each named profile
 * that has a kind a launch can start. A profile with both Run and Debug leaves the kind to F5 or «Run Without
 * Debugging»; another gets its first such kind.
 */
export function dynamicLaunches(profiles: readonly LaunchProfile[]): LaunchEntry[] {
  const entry = { type: 'testo', request: 'launch' } as const;
  const named = profiles.flatMap((profile): LaunchEntry[] => {
    const kinds = LAUNCH_KINDS.filter((kind) => profile.kinds.includes(kind));
    const [first] = kinds;
    if (first === undefined) {
      return [];
    }
    const both = kinds.includes('run') && kinds.includes('debug');
    return [{ ...entry, name: `Testo: ${profile.name}`, profile: profile.name, ...(both ? {} : { kind: first }) }];
  });
  return [{ ...entry, name: 'Testo: all tests' }, { ...entry, name: 'Testo: current file', paths: ['${file}'] }, ...named];
}

function isLaunchKind(value: unknown): value is LaunchKind {
  return typeof value === 'string' && (LAUNCH_KINDS as readonly string[]).includes(value);
}
