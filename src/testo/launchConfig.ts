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
 * The configurations Run and Debug offers without a launch.json: every test, the current file, the current test, and
 * each named profile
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
  return [
    { ...entry, name: 'Testo: all tests' },
    { ...entry, name: 'Testo: current file', paths: ['${file}'] },
    { ...entry, name: 'Testo: current test', paths: ['${file}:${lineNumber}'] },
    ...named,
  ];
}

/** A path of a launch and the zero-based row its `:<line>` suffix names; `${file}:${lineNumber}` is one. */
export function splitLine(entry: string): { readonly path: string; readonly row?: number } {
  const match = /^(.+):([1-9]\d*)$/.exec(entry);
  return match?.[1] === undefined || match[2] === undefined ? { path: entry } : { path: match[1], row: Number(match[2]) - 1 };
}

/**
 * Whether the line of a `:<line>` path applies: only when [place] is the one test file found there ([files], the
 * paths of the file items under it). A folder or a path without tests takes no line, so the entry names no tests.
 */
export function lineAppliesTo(place: string, files: readonly string[]): boolean {
  return files.length === 1 && files[0] === place;
}

/**
 * The innermost of [items] and their children whose lines hold [row]: a test method or function, else its class;
 * `undefined` outside them all. A child with the same lines as its parent (a data set without its own place) is
 * not taken, so the whole test runs.
 */
export function innermostAt<T>(
  items: readonly T[],
  row: number,
  lines: (item: T) => { readonly start: number; readonly end: number } | undefined,
  children: (item: T) => readonly T[],
): T | undefined {
  const holder = items.find((item) => {
    const place = lines(item);
    return place !== undefined && place.start <= row && row <= place.end;
  });
  if (holder === undefined) {
    return undefined;
  }
  const outer = lines(holder);
  const narrower = children(holder).filter((child) => {
    const place = lines(child);
    return place !== undefined && (place.start !== outer?.start || place.end !== outer.end);
  });
  return innermostAt(narrower, row, lines, children) ?? holder;
}

function isLaunchKind(value: unknown): value is LaunchKind {
  return typeof value === 'string' && (LAUNCH_KINDS as readonly string[]).includes(value);
}
