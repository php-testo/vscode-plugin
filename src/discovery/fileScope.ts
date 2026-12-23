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
