import { resolvePath } from '../coverage/paths';
import { normalizePath } from './locationHint';

/** One entry of `testo.pathMappings`: a host folder and the folder the container sees it as. */
export interface PathMapping {
  /** Absolute, as {@link normalizePath} gives it, without a trailing slash. */
  readonly host: string;
  /** Absolute POSIX path as written, without a trailing slash except for `/` itself. */
  readonly container: string;
}

/** `testo.pathMappings` checked: the entries kept, and a warning for each one left out (spec S10, criterion 2). */
export interface PathMappingSettings {
  readonly mappings: readonly PathMapping[];
  readonly problems: readonly string[];
}

/**
 * Reads `testo.pathMappings`; a relative `host` is taken from [workspaceFolder] (criterion 1). On a case-insensitive
 * host a `host` under or above the workspace folder takes the folder's own spelling for the part they share, so mapped
 * results match the discovered items, whose ids compare with case; the part below the folder stays as written.
 */
export function readPathMappings(value: unknown, workspaceFolder: string, caseInsensitiveHost = false): PathMappingSettings {
  if (!Array.isArray(value)) {
    return { mappings: [], problems: [] };
  }
  const mappings: PathMapping[] = [];
  const problems: string[] = [];
  const root = trimSlash(normalizePath(workspaceFolder));
  value.forEach((entry: unknown, index) => {
    const reason = entryProblem(entry);
    if (reason !== undefined) {
      problems.push(`testo.pathMappings: entry ${String(index + 1)} is ignored: ${reason}.`);
      return;
    }
    const { host, container } = entry as { host: string; container: string };
    mappings.push({ host: spelledAs(root, trimSlash(resolvePath(root, host.trim())), caseInsensitiveHost), container: trimSlash(container.trim()) || '/' });
  });
  return { mappings, problems };
}

function entryProblem(entry: unknown): string | undefined {
  if (typeof entry !== 'object' || entry === null) {
    return 'it is not an object with host and container strings';
  }
  const { host, container } = entry as Record<string, unknown>;
  if (typeof host !== 'string' || typeof container !== 'string') {
    return 'it is not an object with host and container strings';
  }
  if (host.trim() === '') {
    return 'its host is empty';
  }
  return container.trim().startsWith('/') ? undefined : 'its container does not start with /';
}

/**
 * [host] with the part it shares with [root] spelt as [root] is, when one lies under the other without regard to case:
 * a host under the folder keeps the rest as written, a host above it takes the folder's spelling whole.
 */
function spelledAs(root: string, host: string, ignoreCase: boolean): string {
  if (!ignoreCase) {
    return host;
  }
  if (restUnder(host, root, true) !== undefined) {
    return root + host.slice(root.length);
  }
  return restUnder(root, host, true) !== undefined ? root.slice(0, host.length) : host;
}

function trimSlash(value: string): string {
  return value.length > 1 ? value.replace(/\/+$/, '') : value;
}

/**
 * Maps paths between the host and the container: the entry whose side is the longest prefix of the path at a `/`
 * boundary wins; a path under no entry is passed unchanged. Host paths are compared after {@link normalizePath}, without
 * regard to case on a Windows host; container paths as written.
 */
export class PathMapper {
  constructor(
    private readonly mappings: readonly PathMapping[],
    private readonly caseInsensitiveHost: boolean,
  ) {}

  /** Whether any mapping is set. */
  get active(): boolean {
    return this.mappings.length > 0;
  }

  /** Whether [hostPath] lies under an entry's host folder. */
  isMapped(hostPath: string): boolean {
    return this.hostMatch(hostPath) !== undefined;
  }

  toContainer(hostPath: string): string {
    const match = this.hostMatch(hostPath);
    return match === undefined ? hostPath : join(match.mapping.container, match.rest);
  }

  toHost(containerPath: string): string {
    const match = longest(this.mappings, (mapping) => restUnder(containerPath, mapping.container, false));
    return match === undefined ? containerPath : join(match.mapping.host, match.rest);
  }

  private hostMatch(hostPath: string): Match | undefined {
    const normalized = normalizePath(hostPath);
    return longest(this.mappings, (mapping) => restUnder(normalized, mapping.host, this.caseInsensitiveHost));
  }
}

interface Match {
  readonly mapping: PathMapping;
  /** What follows the matched folder, without a leading slash; '' for the folder itself. */
  readonly rest: string;
}

function longest(mappings: readonly PathMapping[], restOf: (mapping: PathMapping) => string | undefined): Match | undefined {
  let best: (Match & { length: number }) | undefined;
  for (const mapping of mappings) {
    const rest = restOf(mapping);
    if (rest !== undefined && (best === undefined || rest.length < best.length)) {
      best = { mapping, rest, length: rest.length };
    }
  }
  return best === undefined ? undefined : { mapping: best.mapping, rest: best.rest };
}

/** The part of [file] below [folder] at a `/` boundary, '' for the folder itself, undefined when not under it. */
function restUnder(file: string, folder: string, ignoreCase: boolean): string | undefined {
  const comparedFile = ignoreCase ? file.toLowerCase() : file;
  const comparedFolder = ignoreCase ? folder.toLowerCase() : folder;
  const root = comparedFolder === '/' ? '' : comparedFolder;
  if (comparedFile === comparedFolder) {
    return '';
  }
  return comparedFile.startsWith(`${root}/`) ? file.slice(root.length + 1) : undefined;
}

function join(folder: string, rest: string): string {
  if (rest === '') {
    return folder;
  }
  return folder === '/' ? `/${rest}` : `${folder}/${rest}`;
}

/** What decides whether a workspace folder can run under its mappings and prefix. */
export interface FolderCheck {
  readonly mapper: PathMapper;
  /** Whether `testo.commandPrefix` is set. */
  readonly prefixed: boolean;
  readonly windowsHost: boolean;
  /** The working directory on the host. */
  readonly cwd: string;
  /** The Testo script on the host. */
  readonly script: string;
}

/** Why no process may start for the folder (criterion 6); undefined when it may. */
export function folderProblem(check: FolderCheck): string | undefined {
  if (check.mapper.active) {
    const outside = [check.cwd, check.script].find((file) => !check.mapper.isMapped(file));
    return outside === undefined ? undefined : `${outside} is not under any entry of testo.pathMappings.`;
  }
  return check.prefixed && check.windowsHost ? 'Set testo.pathMappings: a Windows path cannot reach the container.' : undefined;
}

/**
 * A file Testo named, on the host, when the folder that ran it is not known (a link in the panel): the first of the
 * folders' [mappers] whose mapping lands on an existing file, else the file as named.
 */
export function hostFileOf(file: string, mappers: readonly PathMapper[], exists: (file: string) => boolean): string {
  for (const mapper of mappers) {
    const host = mapper.toHost(file);
    if (host !== file && exists(host)) {
      return host;
    }
  }
  return file;
}
