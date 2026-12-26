import * as path from 'node:path';
import { normalizePath } from './locationHint';
import type { HistoryProfile } from './retention';
import type { RunRequest } from './runManifest';
import type { RunScope } from './runScope';

/** What Repeat Run shows when none of the recorded tests exists any more (S7 criterion 17). */
export const NONE_LEFT = "None of this run's tests exist any more.";

/** A workspace folder by its name and path. */
export interface NamedFolder {
  readonly name: string;
  readonly path: string;
}

/**
 * The run Repeat Run starts (criterion 17): every test but [exclude], the [include]d ones, or none left. [missing] are
 * the included keys that no longer name an item; [closedFolder] the workspace folder of a recorded scope that is not open.
 */
export type RepeatRequest<T> =
  | { readonly kind: 'all'; readonly exclude: readonly T[]; readonly missing: readonly string[] }
  | { readonly kind: 'some'; readonly include: readonly T[]; readonly exclude: readonly T[]; readonly missing: readonly string[] }
  | { readonly kind: 'scope'; readonly folder: NamedFolder; readonly scope: RunScope; readonly missing: readonly string[] }
  | { readonly kind: 'none'; readonly missing: readonly string[]; readonly closedFolder?: string };

/**
 * Rebuilds the recorded [request] over the [folders] open now: each location key is resolved in the folder of its
 * name, else in the only folder, and its test id given to [item]. A data-set key has no coordinates, so it falls back
 * to its test. An empty include with an exclude is a run of all tests minus the excluded ones.
 */
export function repeatRequest<T>(request: RunRequest, folders: readonly NamedFolder[], item: (testId: string) => T | undefined): RepeatRequest<T> {
  const resolve = (keys: readonly string[]): { found: T[]; missing: string[] } => {
    const found: T[] = [];
    const missing: string[] = [];
    for (const key of keys) {
      const id = testIdOf(key, folders);
      const each = id === undefined ? undefined : item(id);
      if (each === undefined) {
        missing.push(key);
      } else {
        found.push(each);
      }
    }
    return { found, missing };
  };
  if (request === 'all') {
    return { kind: 'all', exclude: [], missing: [] };
  }
  if ('scope' in request) {
    const folder = folderNamed(request.folder, folders);
    return folder === undefined ? { kind: 'none', missing: [], closedFolder: request.folder } : { kind: 'scope', folder, scope: mapConfig(request.scope, (config) => path.posix.join(normalizePath(folder.path), config)), missing: [] };
  }
  const exclude = resolve(request.exclude).found;
  if (request.include.length === 0) {
    return { kind: 'all', exclude, missing: [] };
  }
  const include = resolve(request.include);
  return include.found.length === 0
    ? { kind: 'none', missing: include.missing }
    : { kind: 'some', include: include.found, exclude, missing: include.missing };
}

/** The one notice Repeat Run shows for [rebuilt] (criterion 17): the tests left out, or that none is left. */
export function repeatNotice(rebuilt: RepeatRequest<unknown>): { readonly severity: 'warning' | 'info'; readonly text: string } | undefined {
  if (rebuilt.kind === 'none') {
    return { severity: 'info', text: rebuilt.closedFolder === undefined ? NONE_LEFT : `The workspace folder ${rebuilt.closedFolder} of this run is not open.` };
  }
  return rebuilt.missing.length === 0 ? undefined : { severity: 'warning', text: `These tests of the run no longer exist: ${rebuilt.missing.join(', ')}` };
}

/** What a rerun of a CodeLens scope in another kind shows: its runner runs a scope only as a Run (S13 criterion 8). */
export const SCOPE_RUN_ONLY = 'This run came from a CodeLens or Run with Arguments and repeats only as a Run.';

/** What a rerun from the Command Palette shows while the Tests view shows no run. */
export const NO_RUN_SHOWN = 'The Tests view shows no Testo run to rerun.';

/**
 * Whether [rebuilt] reruns in [kind], undefined for its recorded kind (S13 criterion 8): a CodeLens scope only in Run,
 * the only kind its runner has; tests in any kind.
 */
export function repeatsIn(rebuilt: RepeatRequest<unknown>, kind: HistoryProfile | undefined): boolean {
  return rebuilt.kind !== 'scope' || kind === undefined || kind === 'run';
}

/** The profile Repeat Run starts: a named profile of the run's kind, or a built-in one. */
export type RepeatTarget = { readonly named: string; readonly kind: HistoryProfile } | { readonly builtIn: HistoryProfile };

/**
 * The profile a repeated run takes (spec S11, criterion 24): the named profile [recorded] used when one of that name
 * still has its kind, else the built-in profile {@link repeatProfile} picks. [kind] repeats it in another kind (spec
 * S13, criterion 8): the recorded name's profile of that kind, else the built-in one.
 */
export function repeatTarget(
  recorded: { readonly profile: HistoryProfile; readonly profileName?: string },
  registered: ReadonlySet<HistoryProfile>,
  hasNamed: (name: string, kind: HistoryProfile) => boolean,
  kind: HistoryProfile = recorded.profile,
): RepeatTarget {
  const { profileName } = recorded;
  return profileName !== undefined && hasNamed(profileName, kind) ? { named: profileName, kind } : { builtIn: repeatProfile(kind, registered) };
}

/**
 * The presets a repeated built-in run takes (spec S14, criteria 12, 12a): those [recorded] used, by folder, in the run's
 * kind or in [kind] (spec S13, criterion 8); undefined leaves the choice to {@link repeatTarget}.
 */
export function repeatPreset(
  recorded: { readonly profile: HistoryProfile; readonly presets?: Readonly<Record<string, string>> },
  kind: HistoryProfile = recorded.profile,
): { readonly presets: Readonly<Record<string, string>>; readonly kind: HistoryProfile } | undefined {
  const { presets } = recorded;
  return presets === undefined || Object.keys(presets).length === 0 ? undefined : { presets, kind };
}

/**
 * What Repeat Run starts: the named profile while it exists ({@link repeatTarget}), else the presets the run recorded
 * ({@link repeatPreset}), else a built-in profile. A run of a preset's own profile records both its label and its file,
 * so it repeats by its label and, once that label is gone, by its file.
 */
export function repeatChoice(
  recorded: { readonly profile: HistoryProfile; readonly profileName?: string; readonly presets?: Readonly<Record<string, string>> },
  registered: ReadonlySet<HistoryProfile>,
  hasNamed: (name: string, kind: HistoryProfile) => boolean,
  kind: HistoryProfile = recorded.profile,
): RepeatTarget | { readonly presets: Readonly<Record<string, string>>; readonly kind: HistoryProfile } {
  const target = repeatTarget(recorded, registered, hasNamed, kind);
  return 'named' in target ? target : (repeatPreset(recorded, kind) ?? target);
}

/** The profile a repeated run takes: the recorded one when it is registered, else Run (criterion 17). */
export function repeatProfile(recorded: HistoryProfile, registered: ReadonlySet<HistoryProfile>): HistoryProfile {
  return registered.has(recorded) ? recorded : 'run';
}

/** The test id location [key] names under [folders], or undefined when its folder is not open and there are several. */
function testIdOf(key: string, folders: readonly NamedFolder[]): string | undefined {
  const slash = key.indexOf('/');
  if (slash < 0) {
    return undefined;
  }
  const name = key.slice(0, slash);
  const folder = folderNamed(name, folders);
  return folder === undefined ? undefined : path.posix.join(normalizePath(folder.path), key.slice(slash + 1));
}

/** The folder named [name], else the only folder. */
function folderNamed(name: string, folders: readonly NamedFolder[]): NamedFolder | undefined {
  return folders.find((each) => each.name === name) ?? (folders.length === 1 ? folders[0] : undefined);
}

function mapConfig(scope: RunScope, map: (config: string) => string): RunScope {
  return scope.kind === 'group' || scope.kind === 'arguments' ? scope : { ...scope, config: map(scope.config) };
}

/** The request `run.json` records for [scope] run in [folder]: its config file relative to the folder (S7 0.6, criterion 2). */
export function scopeRequest(scope: RunScope, folder: NamedFolder): RunRequest {
  return { scope: mapConfig(scope, (config) => path.posix.relative(normalizePath(folder.path), normalizePath(config))), folder: folder.name };
}
