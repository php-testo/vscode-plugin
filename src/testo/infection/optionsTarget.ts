import * as path from 'node:path';
import type { FormTarget } from '../../form/target';
import type { ListedRun } from '../runFolders';

/**
 * Where «Mutation Options…» opens the form (spec S11, criterion 23): the Mutation section of the named profile the Testo
 * run of the mutation run in [dir] recorded, while [profiles] names it (criterion 24); else of the folder defaults of the
 * workspace folder whose process that run mutated; else of [fallback], a folder URI.
 */
export function mutationOptionsTarget(
  dir: string | undefined,
  history: readonly ListedRun[],
  folders: readonly { readonly name: string; readonly uri: string }[],
  fallback: string,
  profiles: readonly string[] = [],
): FormTarget {
  const origin = dir === undefined ? undefined : originOf(dir, history);
  const profile = origin?.run.manifest.profileName;
  if (profile !== undefined && profiles.includes(profile)) {
    return { profile, section: 'Mutation' };
  }
  const name = origin?.run.manifest.processes?.[origin.processIndex]?.folder;
  const folder = folders.find((each) => each.name === name)?.uri ?? fallback;
  return { folder, section: 'Mutation' };
}

/** The history run that holds [dir], and the index of its process `p<N>` that [dir] is under. */
function originOf(dir: string, history: readonly ListedRun[]): { readonly run: ListedRun; readonly processIndex: number } | undefined {
  for (const run of history) {
    const [first] = path.relative(run.path, dir).split(path.sep);
    const index = first === undefined ? undefined : /^p(\d+)$/.exec(first)?.[1];
    if (index !== undefined) {
      return { run, processIndex: Number(index) };
    }
  }
  return undefined;
}
