import * as path from 'node:path';
import { normalizePath } from './locationHint';

/** What decides the directory Testo runs in. Paths may be relative to the workspace folder. */
export interface WorkingDirectoryInput {
  readonly workspaceFolder: string;
  /** The Testo script, absolute. */
  readonly executable: string;
  /** The directory the user set, if any. */
  readonly cwd?: string;
  /** The configuration file the user set, if any. */
  readonly config?: string;
  readonly exists: (path: string) => boolean;
}

const PROJECT_MARKERS = ['testo.php', 'composer.json'];

/** The `testo.*` settings behind {@link WorkingDirectoryInput}: a change of any of them may move the run directory. */
export const RUN_DIRECTORY_SETTINGS: readonly string[] = ['cwd', 'config', 'executable'];

/**
 * The directory Testo runs in, with forward slashes; the first rule that applies wins, as in the IDEA plugin
 * (`TestoRunPaths`): the directory the user set; the directory of a configuration file named `testo.php`; walking up
 * from the executable, inside the workspace folder, the first folder holding `testo.php` or `composer.json`; the
 * workspace folder.
 */
export function workingDirectory(input: WorkingDirectoryInput): string {
  const root = normalizePath(input.workspaceFolder).replace(/\/$/, '');
  if (input.cwd !== undefined) {
    return resolve(root, input.cwd);
  }
  if (input.config !== undefined && path.posix.basename(normalizePath(input.config)) === 'testo.php') {
    return path.posix.dirname(resolve(root, input.config));
  }
  const executable = resolve(root, input.executable);
  if (executable.startsWith(`${root}/`)) {
    for (let directory = path.posix.dirname(executable); directory.startsWith(root); directory = path.posix.dirname(directory)) {
      if (PROJECT_MARKERS.some((marker) => input.exists(`${directory}/${marker}`))) {
        return directory;
      }
      if (directory === root) {
        break;
      }
    }
  }
  return root;
}

function resolve(root: string, target: string): string {
  const normalized = normalizePath(target);
  return isAbsolute(normalized) ? normalized : path.posix.join(root, normalized);
}

function isAbsolute(normalized: string): boolean {
  return normalized.startsWith('/') || /^[a-z]:\//.test(normalized);
}
