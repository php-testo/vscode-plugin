import * as path from 'node:path';
import type { ListedRun } from '../runFolders';
import { pathFilter } from './arguments';
import { coverageRoot, coveredSourceFiles } from './coverageCopy';
import { mutationTitle } from './model';
import { missingHint, readiness } from './readiness';
import { sourceOf } from './rerun';

/**
 * [selected], a file or directory picked on the host, as the coverage spells it (`KI:TestoMutationService.kt:555-572`):
 * a file's source, a directory with a trailing slash, found through a covered file under it; empty when the directory
 * holds the whole coverage, undefined when nothing under it is covered. [ignoreCase] on a Windows host, where VS Code
 * spells the drive in lower case and PHP may not.
 */
export function mutationFilterFor(
  selected: string,
  directory: boolean,
  coveredFiles: readonly string[],
  sources: readonly string[],
  ignoreCase: boolean = process.platform === 'win32',
): string | undefined {
  const picked = selected.replace(/\\/g, '/').replace(/\/+$/, '');
  if (!directory) {
    return sourceOf(picked, sources);
  }
  const prefix = `${picked}/`;
  const key = (each: string): string => (ignoreCase ? each.toLowerCase() : each);
  for (const covered of coveredFiles) {
    const file = covered.replace(/\\/g, '/');
    if (!key(file).startsWith(key(prefix))) {
      continue;
    }
    const source = sourceOf(file, sources);
    if (source === undefined) {
      continue;
    }
    const root = file.slice(0, file.length - source.length);
    return prefix.length > root.length ? prefix.slice(root.length) : '';
  }
  return undefined;
}

/** The run «Mutate <name>» starts from for a workspace folder, found by {@link mutateSourceRun}. */
export interface MutateSourceRun {
  readonly runFolder: string;
  readonly processIndex: number;
  readonly label: string;
  /** The process's coverage-xml folder, the one holding `index.xml`. */
  readonly coverageXml: string;
}

/**
 * The newest complete run of the workspace folder named [folder], profile `coverage` or `mutation`, that gave the folder
 * one process which passes criterion 3 (spec S9, criterion 2, Q7): VS Code exposes no «shown coverage run» as IDEA does.
 */
export function mutateSourceRun(runs: readonly ListedRun[], folder: string, isFile?: (file: string) => boolean): MutateSourceRun | undefined {
  const newestFirst = [...runs].sort((left, right) => right.manifest.startedAt - left.manifest.startedAt);
  for (const run of newestFirst) {
    const { manifest } = run;
    if (manifest.profile !== 'coverage' && manifest.profile !== 'mutation') {
      continue;
    }
    const indexes = (manifest.processes ?? []).flatMap((process, index) => (process.folder === folder ? [index] : []));
    const [index] = indexes;
    if (index === undefined || indexes.length !== 1) {
      continue;
    }
    const ready = readiness(manifest, index, path.join(run.path, `p${String(index)}`), isFile);
    if (ready.kind === 'ready') {
      return { runFolder: run.path, processIndex: index, label: manifest.label, coverageXml: ready.coverageXml };
    }
  }
  return undefined;
}

/** A source run with what its coverage covers, read once per run. */
export interface MutateSource {
  readonly runFolder: string;
  readonly processIndex: number;
  readonly label: string;
  /** The covered sources, relative to [root] as coverage-xml names them. */
  readonly sources: readonly string[];
  /** The project root of the coverage as the interpreter names it; undefined when the index names none. */
  readonly root: string | undefined;
  /** The covered sources as host paths. */
  readonly coveredFiles: readonly string[];
}

/**
 * [found] with what its coverage covers, the host path of each covered source by [toHost] (the interpreter's path to
 * the host's); undefined when its index cannot be read.
 */
export function readMutateSource(found: MutateSourceRun, toHost: (interpreterPath: string) => string | undefined): MutateSource | undefined {
  let sources: string[];
  let root: string | undefined;
  try {
    sources = coveredSourceFiles(found.coverageXml);
    root = coverageRoot(found.coverageXml);
  } catch {
    return undefined;
  }
  const base = root?.replace(/\\/g, '/').replace(/\/+$/, '');
  const coveredFiles = base === undefined ? [] : sources.flatMap((source) => toHost(`${base}/${source}`) ?? []);
  return { runFolder: found.runFolder, processIndex: found.processIndex, label: found.label, sources, root, coveredFiles };
}

/** A mutation run narrowed to a file or folder (criteria 2, 7). */
export interface MutateTarget {
  readonly runFolder: string;
  readonly processIndex: number;
  /** The `--filter`; none for a folder that holds all the coverage. */
  readonly filter?: string;
  /** The file or folder name. */
  readonly name: string;
  /** The run's title: «<run label> · <name>» when narrowed (`KI:TestoMutationService.kt:518`). */
  readonly title: string;
}

/** What mutating [selected] from [source] takes, or undefined when the source run covers nothing there (`KI:TestoCoverageMutation.kt:44-50`). */
export function mutateTarget(source: MutateSource, selected: string, directory: boolean): MutateTarget | undefined {
  const relative = mutationFilterFor(selected, directory, source.coveredFiles, source.sources);
  if (relative === undefined) {
    return undefined;
  }
  const name = path.basename(selected.replace(/\\/g, '/').replace(/\/+$/, ''));
  const at = { runFolder: source.runFolder, processIndex: source.processIndex, name };
  return relative === '' ? { ...at, title: source.label } : { ...at, filter: pathFilter(relative, source.root), title: `${source.label} · ${name}` };
}

/** Each covered file of [source] inside [folderRoot], and every folder from it up to [folderRoot]: where «Mutate» shows. */
export function mutatablePaths(source: MutateSource, folderRoot: string): string[] {
  const root = path.normalize(folderRoot).replace(/[\\/]+$/, '');
  const paths = new Set<string>();
  for (const covered of source.coveredFiles) {
    let current = path.normalize(covered);
    if (!isInside(current, root)) {
      continue;
    }
    while (current !== root && isInside(current, root)) {
      paths.add(current);
      current = path.dirname(current);
    }
    paths.add(root);
  }
  return [...paths];
}

function isInside(file: string, root: string): boolean {
  const relative = path.relative(root, file);
  return relative !== '' && !relative.startsWith('..') && !path.isAbsolute(relative);
}

/** Why «Mutate [name]» starts nothing: no ready run of the folder (criterion 3's hint), or a run [sourceLabel] that covered nothing there. */
export function mutateRefusal(name: string, sourceLabel: string | undefined): string {
  return `${mutationTitle(name)}. ${sourceLabel === undefined ? `${missingHint('notFinished')}.` : `The run ${sourceLabel} covered nothing there.`}`;
}
