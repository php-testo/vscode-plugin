import * as path from 'node:path';
import { normalizePath } from '../testo/locationHint';

/** Whether [name] is absolute on Windows or POSIX, whatever the platform the extension runs on. */
export function isAbsoluteAnywhere(name: string): boolean {
  return /^(?:[A-Za-z]:)?[\\/]/.test(name);
}

/** [name] resolved against [base] when relative, as `normalizePath` gives it, with `.` and `..` parts taken out. */
export function resolvePath(base: string, name: string): string {
  const joined = isAbsoluteAnywhere(name) ? normalizePath(name) : `${normalizePath(base).replace(/\/$/, '')}/${normalizePath(name)}`;
  const normalized = path.posix.normalize(joined);
  // posix.normalize folds the leading `//` of a UNC path (`\\server\share`, `\\wsl.localhost\…`).
  return joined.startsWith('//') && !normalized.startsWith('//') ? `/${normalized}` : normalized;
}

/**
 * Whether coverage of [file] is shown (criteria 11, 12): it lies in the workspace [folder] and not under the
 * `vendor/` of the process's working directory [cwd]. Paths are compared after `normalizePath`.
 */
export function inScope(file: string, folder: string, cwd: string): boolean {
  const normalized = normalizePath(file);
  return normalized.startsWith(directoryPrefix(folder)) && !normalized.startsWith(`${directoryPrefix(cwd)}vendor/`);
}

function directoryPrefix(directory: string): string {
  return `${normalizePath(directory).replace(/\/$/, '')}/`;
}
