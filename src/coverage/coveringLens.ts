import type { FileDeclarations } from '../discovery/declarations';
import { normalizePath } from '../testo/locationHint';

/** Zero-based lines of a declaration: its name and the end of its body. */
export interface DeclarationLines {
  readonly line: number;
  readonly endLine: number;
}

/** The methods of every class, interface and trait, and the free functions, of [file] (criterion 19). */
export function callableLines(file: FileDeclarations): DeclarationLines[] {
  return [...file.classes.flatMap((cls) => cls.methods), ...file.functions]
    .map(({ line, endLine }) => ({ line, endLine }))
    .sort((a, b) => a.line - b.line);
}

/** A lens: the zero-based line it sits on and the tests that cover the declaration there. */
export interface CoveringLens<T> {
  readonly line: number;
  readonly tests: readonly T[];
}

/**
 * A lens on each of [declarations] whose lines a test covers: the tests of its one-based lines in [tests], each once,
 * in line order (criterion 19).
 */
export function lensesOf<T>(declarations: readonly DeclarationLines[], tests: ReadonlyMap<number, readonly T[]>): CoveringLens<T>[] {
  return declarations.flatMap(({ line, endLine }) => {
    const found = new Set<T>();
    for (let number = line + 1; number <= endLine + 1; number++) {
      for (const test of tests.get(number) ?? []) {
        found.add(test);
      }
    }
    return found.size === 0 ? [] : [{ line, tests: [...found] }];
  });
}

/** The text of a lens over [count] covering tests. */
export function lensTitle(count: number): string {
  return count === 1 ? '1 covering test' : `${String(count)} covering tests`;
}

/** An entry of the lens's pick list: run all its tests, or open one. */
export type PickEntry<T> = { readonly label: string; readonly run: readonly T[] } | { readonly label: string; readonly open: T };

/** «Run all N tests», then one entry per test with its [label] (criterion 20). */
export function pickEntries<T>(tests: readonly T[], label: (test: T) => string): PickEntry<T>[] {
  return [{ label: `Run all ${String(tests.length)} tests`, run: tests }, ...tests.map((test) => ({ label: label(test), open: test }))];
}

/** The per-test data of one file a coverage run reported: tests by one-based line. */
export interface FileTests<T> {
  readonly path: string;
  readonly tests: ReadonlyMap<number, readonly T[]>;
}

/**
 * For each file, the per-test data of the coverage run that reported it last (criterion 19): a later run replaces only
 * the files it reports; a disposed run takes its files away, with no fall back to an older run.
 */
export class CoveringTestsByFile<Run, T> {
  private readonly files = new Map<string, FileTests<T> & { readonly run: Run; readonly startedAt: number }>();

  /** Records [files] of [run], which started at [startedAt] (ms since the epoch); call it in the order the runs end. */
  record(run: Run, startedAt: number, files: readonly FileTests<T>[]): void {
    for (const file of files) {
      this.files.set(normalizePath(file.path), { ...file, run, startedAt });
    }
  }

  forget(run: Run): void {
    for (const [path, file] of this.files) {
      if (file.run === run) {
        this.files.delete(path);
      }
    }
  }

  /**
   * The tests by line of [path], if its modification time [modifiedAt] is not after its run started: a file saved
   * during the run or later may have other lines. Undefined otherwise, and for an unknown [modifiedAt].
   */
  get(path: string, modifiedAt: number | undefined): ReadonlyMap<number, readonly T[]> | undefined {
    const file = this.files.get(normalizePath(path));
    return file === undefined || modifiedAt === undefined || modifiedAt > file.startedAt ? undefined : file.tests;
  }
}
