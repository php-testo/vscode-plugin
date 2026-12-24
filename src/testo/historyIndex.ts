import { readFileSync } from 'node:fs';
import * as path from 'node:path';
import { normalizePath, parseLocationHint, type TestLocation } from './locationHint';
import { locationKey } from './runArchive';
import type { ListedRun } from './runFolders';

/** The lens above a test some archived run holds (S7 criterion 24). */
export const SHOW_HISTORY = 'Show history';

/** The title of the lens's pick list (criterion 26, `B:111`). */
export const RUNS_WITH_TEST = 'Runs with this test';

/** Shown when no archived run holds the test any more (criterion 26, `B:110`). */
export const NO_RUN_WITH_TEST = 'No archived Testo run contains this test yet — run it to record one.';

/** A run of the index: its id, start time and the location keys of its `tests.txt`. */
export interface IndexedRun {
  readonly id: string;
  readonly startedAt: number;
  readonly keys: readonly string[];
}

/** A workspace folder by name and path, as location keys name it. */
export interface KeyFolder {
  readonly name: string;
  readonly path: string;
}

/** Where a test lens may go: the zero-based line of a test declaration and the location keys it stands for. */
export interface LensTest {
  readonly line: number;
  readonly keys: readonly string[];
}

/**
 * Whether [recorded], a key of `tests.txt`, is the test of [key]: equal, a key under it (`<key>::`, as IDEA,
 * `K:tests/console/TestoHistoryIndex.kt:33-48`), or the key of one of its kinds (`<key>@<kind>`, criterion 4 keys a
 * test of several kinds with its kind).
 */
function holds(recorded: string, key: string): boolean {
  return recorded === key || recorded.startsWith(`${key}::`) || recorded.startsWith(`${key}@`);
}

/** Every key [recorded] [holds]: itself and each part of it that ends before a `::` or an `@`. */
function heldKeys(recorded: string): string[] {
  const held = [recorded];
  for (const boundary of recorded.matchAll(/::|@/g)) {
    held.push(recorded.slice(0, boundary.index));
  }
  return held;
}

/** Which archived runs hold which tests (criteria 24, 26). */
export class HistoryIndex {
  private readonly runs: readonly { readonly id: string; readonly held: ReadonlySet<string> }[];

  constructor(runs: readonly IndexedRun[]) {
    this.runs = [...runs].sort((a, b) => b.startedAt - a.startedAt).map((run) => ({ id: run.id, held: new Set(run.keys.flatMap(heldKeys)) }));
  }

  /** The ids of the runs that hold any of [keys], newest start first. */
  runsWith(keys: readonly string[]): string[] {
    return this.runs.filter((run) => keys.some((key) => run.held.has(key))).map((run) => run.id);
  }
}

/** The index of the [runs] the history lists, from the `tests.txt` of each; a run with none holds no test. */
export function loadHistoryIndex(runs: readonly ListedRun[]): HistoryIndex {
  return new HistoryIndex(runs.map((run) => ({ id: run.id, startedAt: run.manifest.startedAt, keys: testsOf(run.path) })));
}

function testsOf(folder: string): string[] {
  try {
    return readFileSync(path.join(folder, 'tests.txt'), 'utf8').split('\n').filter((line) => line !== '');
  } catch {
    return [];
  }
}

/** One lens per line whose tests some run holds, with the keys of every test on that line once (criterion 24). */
export function historyLenses(tests: readonly LensTest[], index: HistoryIndex): LensTest[] {
  const byLine = new Map<number, string[]>();
  for (const test of tests) {
    byLine.set(test.line, [...new Set([...(byLine.get(test.line) ?? []), ...test.keys])]);
  }
  return [...byLine].flatMap(([line, keys]) => (index.runsWith(keys).length === 0 ? [] : [{ line, keys }]));
}

/** The location key of [location] in the innermost of [folders] that holds its file; undefined outside them all. */
export function keyIn(folders: readonly KeyFolder[], location: TestLocation): string | undefined {
  const file = normalizePath(location.path);
  const folder = folders
    .map((each) => ({ ...each, root: normalizePath(each.path).replace(/\/$/, '') }))
    .filter((each) => file.startsWith(`${each.root}/`))
    .sort((a, b) => b.root.length - a.root.length)[0];
  return folder === undefined ? undefined : locationKey(folder.name, folder.path, location);
}

/** The first panel node whose location is the test of [key], a data set of it included (criterion 26). */
export function nodeWithKey(
  nodes: Readonly<Record<string, { readonly locationHint?: string }>>,
  key: string,
  folders: readonly KeyFolder[],
): string | undefined {
  return Object.entries(nodes).find(([, node]) => {
    const location = node.locationHint === undefined ? undefined : parseLocationHint(node.locationHint);
    const recorded = location === undefined ? undefined : keyIn(folders, location);
    return recorded !== undefined && holds(recorded, key);
  })?.[0];
}
