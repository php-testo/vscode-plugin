import { readFileSync, realpathSync, statSync } from 'node:fs';
import * as path from 'node:path';
import { normalizePath } from '../locationHint';

/** The most a mutated file is read for its lines, its diff or its digest: larger files count as unreadable. */
export const RUN_FILE_LIMIT = 4 * 1024 * 1024;

/**
 * [local], a host path a mutation run recorded, in the form to read or open, or undefined when it is not an absolute
 * local path inside one of [roots] (the workspace folders; a drive path is compared ignoring case). A run may come from an imported zip, whose `mutation.json`
 * can name any path: a UNC path would send a login to its host, a device or a FIFO would block a read.
 */
export function runFilePath(local: string, roots: readonly string[]): string | undefined {
  const slashed = normalizePath(local);
  if (slashed.startsWith('//') || !(/^[a-z]:\//.test(slashed) || slashed.startsWith('/'))) {
    return undefined;
  }
  const clean = path.posix.normalize(slashed);
  const windows = /^[a-z]:\//.test(clean);
  const compared = windows ? clean.toLowerCase() : clean;
  const inside = roots.some((root) => {
    const folder = path.posix.normalize(normalizePath(root)).replace(/\/+$/, '');
    return !folder.startsWith('//') && compared.startsWith(`${windows ? folder.toLowerCase() : folder}/`);
  });
  return inside && isInsideReally(clean, roots) ? clean : undefined;
}

/**
 * Whether [file], with every link on its way resolved, still lies inside one of [roots] resolved the same way (#564; IDEA
 * resolves `canonicalFile` first): a link in a workspace folder may point anywhere, and Apply or Ignore would write there.
 */
function isInsideReally(file: string, roots: readonly string[]): boolean {
  // A drive path on a POSIX host names no file here: the check as written stands.
  if (!path.isAbsolute(file)) {
    return true;
  }
  const real = realOf(file);
  return roots.some((root) => path.isAbsolute(root) && isUnder(real, realOf(root)));
}

/** [file] with its links resolved; a missing file or folder is joined as written to its nearest existing parent's real path. */
function realOf(file: string): string {
  try {
    return realpathSync.native(file);
  } catch {
    const parent = path.dirname(file);
    return parent === file ? file : path.join(realOf(parent), path.basename(file));
  }
}

/** The bytes of the regular file at [file], or undefined when it is missing, not a regular file or over [limit]. */
export function readRunFile(file: string, limit: number = RUN_FILE_LIMIT): Buffer | undefined {
  try {
    const stat = statSync(file);
    return stat.isFile() && stat.size <= limit ? readFileSync(file) : undefined;
  } catch {
    return undefined;
  }
}

/** Whether [dir] is [folder] or lies inside it. */
export function isUnder(dir: string, folder: string): boolean {
  const relative = path.relative(path.resolve(folder), path.resolve(dir));
  return relative === '' || (relative !== '..' && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative));
}
