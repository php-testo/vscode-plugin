import { createHash } from 'node:crypto';
import { normalizePath } from '../locationHint';
import { readRunFile } from './runFiles';

/** What the «changed since the run» check reads of a mutation run and of the editor. */
export interface ChangedCheck {
  /** Host paths by the paths the interpreter gave; undefined for a file the extension may not read. */
  readonly localPaths: ReadonlyMap<string, string | undefined>;
  /** SHA-256 of each file when the run read it, by interpreter path (`mutation.json`). */
  readonly fingerprints: ReadonlyMap<string, string>;
  /** Host paths of the documents with unsaved changes. */
  readonly unsaved: ReadonlySet<string>;
}

/**
 * The interpreter paths of the files changed since the run (spec S9, criterion 17): unsaved, or their content no
 * longer has the recorded digest, a deleted or unreadable file included. A file the run has no digest of is changed
 * only when unsaved. Paths compare in one form: VS Code lower-cases the drive letter PHP gives in upper case.
 */
export function changedFiles(check: ChangedCheck): Set<string> {
  const unsaved = new Set([...check.unsaved].map(normalizePath));
  const changed = new Set<string>();
  for (const [file, local] of check.localPaths) {
    const recorded = check.fingerprints.get(file);
    const isUnsaved = local !== undefined && unsaved.has(normalizePath(local));
    if (isUnsaved || (recorded !== undefined && digestOf(local) !== recorded)) {
      changed.add(file);
    }
  }
  return changed;
}

function digestOf(local: string | undefined): string | undefined {
  const content = local === undefined ? undefined : readRunFile(local);
  return content === undefined ? undefined : createHash('sha256').update(content).digest('hex');
}
