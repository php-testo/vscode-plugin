import type { Verdict } from '../panel/model/runModel';
import type { HistoryProfile, Retention } from './retention';
import type { ContainerLaunch } from './runObserver';
import type { RunScope } from './runScope';
import { isRecord, isStringList } from './jsonShape';

/** A report a run wrote, as `run.json` keeps it: [folder] is the workspace folder of the process that wrote it. */
export interface WrittenReport {
  readonly format: string;
  readonly path: string;
  readonly name: string;
  readonly folder: string;
  /** Where the run folder keeps a copy of a report written outside it, relative to the run folder (S7 criterion 5). */
  readonly copy?: string;
}

/** The `run.json` format this extension writes and reads (criteria 2, 16). */
export const MANIFEST_FORMAT = 1;

/**
 * What was run: every test, the location keys included and excluded (criteria 2, 4), or a CodeLens scope in the
 * workspace folder of that name, its config file relative to that folder (S7 0.6, criteria 2, 17).
 */
export type RunRequest =
  | 'all'
  | { readonly include: readonly string[]; readonly exclude: readonly string[] }
  | { readonly scope: RunScope; readonly folder: string };

/** One Testo process of an ended run (criterion 3): [folder] is its workspace folder name. */
export interface ManifestProcess {
  readonly folder: string;
  readonly cwd: string;
  readonly command: readonly string[];
  readonly exitCode: number | null;
  /** Under a prefix or mappings (S10 criterion 24). */
  readonly container?: ContainerLaunch;
}

/** What `run.json` gains when its run ends (criterion 3). */
export interface RunEnding {
  readonly processes: readonly ManifestProcess[];
  /** The number of tests of each status. */
  readonly counts: Readonly<Record<string, number>>;
  /** S4's verdict; absent when the panel gave none. */
  readonly verdict?: Verdict;
  readonly reports: readonly WrittenReport[];
  readonly cancelled: boolean;
  readonly endedAt: number;
}

/** `run.json` of a run: written at its start (criterion 2), completed at its end (criterion 3). */
export interface RunManifest extends Partial<RunEnding> {
  readonly format: typeof MANIFEST_FORMAT;
  readonly profile: HistoryProfile;
  /** The named profile the run used, besides its profile id (spec S11, criterion 24). */
  readonly profileName?: string;
  /** A run of a built-in profile: the active preset file of each workspace folder path that had one (spec S14, criterion 12). */
  readonly presets?: Readonly<Record<string, string>>;
  /** The workspace folder paths of the run (S5 criterion 5). */
  readonly folders: readonly string[];
  readonly label: string;
  readonly startedAt: number;
  readonly request: RunRequest;
  readonly versions: { readonly extension: string; readonly testo?: string };
  readonly retention: Retention;
}

/** `run.json` at the start of a run: format 1, retention `auto` (criterion 2). */
export function startManifest(fields: Omit<RunManifest, 'format' | 'retention' | keyof RunEnding>): RunManifest {
  return { format: MANIFEST_FORMAT, ...fields, retention: 'auto' };
}

/** [started] with the fields of the run's [ending] (criterion 3). */
export function endedManifest(started: RunManifest, ending: RunEnding): RunManifest {
  return { ...started, ...ending };
}

/** A read `run.json`: a manifest, complete once `endedAt` is set; one of a newer format; or not a manifest. */
export type ManifestRead =
  | { readonly kind: 'manifest'; readonly manifest: RunManifest; readonly complete: boolean }
  | { readonly kind: 'newer' }
  | { readonly kind: 'invalid' };

/** Reads the text of a `run.json` (criteria 3, 16). */
export function readManifest(text: string): ManifestRead {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return { kind: 'invalid' };
  }
  if (!isRecord(value) || typeof value['format'] !== 'number') {
    return { kind: 'invalid' };
  }
  if (value['format'] > MANIFEST_FORMAT) {
    return { kind: 'newer' };
  }
  const manifest = value['format'] === MANIFEST_FORMAT && isManifest(value) ? value : undefined;
  return manifest === undefined ? { kind: 'invalid' } : { kind: 'manifest', manifest, complete: manifest.endedAt !== undefined };
}

function isManifest(v: Record<string, unknown>): v is Record<string, unknown> & RunManifest {
  return (
    isProfile(v['profile']) &&
    optional(v['profileName'], (each) => typeof each === 'string') &&
    optional(v['presets'], (each) => isRecord(each) && Object.values(each).every((file) => typeof file === 'string')) &&
    isStringList(v['folders']) &&
    typeof v['label'] === 'string' &&
    typeof v['startedAt'] === 'number' &&
    isRequest(v['request']) &&
    isVersions(v['versions']) &&
    isRetention(v['retention']) &&
    optional(v['processes'], (each) => Array.isArray(each) && each.every(isProcess)) &&
    optional(v['counts'], (each) => isRecord(each) && Object.values(each).every((count) => typeof count === 'number')) &&
    optional(v['verdict'], (each) => each === 'success' || each === 'failure' || each === 'successCancelled' || each === 'failureCancelled') &&
    optional(v['reports'], (each) => Array.isArray(each) && each.every(isReport)) &&
    optional(v['cancelled'], (each) => typeof each === 'boolean') &&
    optional(v['endedAt'], (each) => typeof each === 'number')
  );
}

function optional(value: unknown, check: (value: unknown) => boolean): boolean {
  return value === undefined || check(value);
}

function isProfile(value: unknown): value is HistoryProfile {
  return value === 'run' || value === 'debug' || value === 'coverage' || value === 'mutation';
}

function isRetention(value: unknown): value is Retention {
  return value === 'auto' || value === 'discard' || value === 'locked';
}

function isRequest(value: unknown): value is RunRequest {
  return (
    value === 'all' ||
    (isRecord(value) && isStringList(value['include']) && isStringList(value['exclude'])) ||
    (isRecord(value) && typeof value['folder'] === 'string' && isScope(value['scope']))
  );
}

function isScope(value: unknown): value is RunScope {
  if (!isRecord(value)) {
    return false;
  }
  switch (value['kind']) {
    case 'group':
      return isStringList(value['groups']);
    case 'suite':
      return typeof value['config'] === 'string' && typeof value['suite'] === 'string';
    case 'config':
      return typeof value['config'] === 'string';
    case 'arguments':
      return isStringList(value['arguments']);
    default:
      return false;
  }
}

function isVersions(value: unknown): boolean {
  return isRecord(value) && typeof value['extension'] === 'string' && optional(value['testo'], (each) => typeof each === 'string');
}

function isProcess(value: unknown): boolean {
  return (
    isRecord(value) &&
    typeof value['folder'] === 'string' &&
    typeof value['cwd'] === 'string' &&
    isStringList(value['command']) &&
    (typeof value['exitCode'] === 'number' || value['exitCode'] === null) &&
    optional(value['container'], isContainerLaunch)
  );
}

/** Whether [value] is a {@link ContainerLaunch} as `run.json` and `output.log` keep it. */
export function isContainerLaunch(value: unknown): value is ContainerLaunch {
  return (
    isRecord(value) &&
    isStringList(value['prefix']) &&
    Array.isArray(value['mappings']) &&
    value['mappings'].every((mapping) => isRecord(mapping) && typeof mapping['host'] === 'string' && typeof mapping['container'] === 'string') &&
    typeof value['echo'] === 'string' &&
    typeof value['cwd'] === 'string'
  );
}

function isReport(value: unknown): value is WrittenReport {
  return (
    isRecord(value) &&
    ['format', 'path', 'name', 'folder'].every((key) => typeof value[key] === 'string') &&
    optional(value['copy'], (each) => typeof each === 'string')
  );
}
