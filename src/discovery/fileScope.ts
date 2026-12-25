import { minimatch } from 'minimatch';

/** The `testo.include` and `testo.exclude` globs of one workspace folder. */
export interface FileScope {
  readonly include: string;
  readonly exclude: string;
}

/** Whether a file, by its path relative to its workspace folder, is searched for tests. */
export function inScope(relativePath: string, scope: FileScope): boolean {
  const path = relativePath.replace(/\\/g, '/');
  return minimatch(path, scope.include, { dot: true }) && !minimatch(path, scope.exclude, { dot: true });
}

/** The globs of a `files.exclude` value that hide always; one with a sibling condition (`{ when }`) is left out. */
export function filesExcludeGlobs(raw: unknown): string[] {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    return [];
  }
  return Object.entries(raw).flatMap(([glob, value]) => (value === true ? [glob] : []));
}

/** Whether a file, by its path relative to its workspace folder, or a folder above it matches one of [globs]. */
export function hiddenBy(relativePath: string, globs: readonly string[]): boolean {
  const parts = relativePath.replace(/\\/g, '/').split('/');
  const paths = parts.map((_, index) => parts.slice(0, index + 1).join('/'));
  return globs.some((glob) => paths.some((path) => minimatch(path, glob, { dot: true })));
}
