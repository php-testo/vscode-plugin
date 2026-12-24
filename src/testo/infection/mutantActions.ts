import type { Mutant } from './model';
import type { MutantTest, MutantTests } from './viewText';

/** One line of a mutant's «Tests» list; [T] is a Test Explorer item. */
export type TestsMenuEntry<T> =
  | { readonly kind: 'separator'; readonly label: string }
  /** A test; [item] opens its declaration, and is undefined when Test Explorer does not have the test. */
  | { readonly kind: 'test'; readonly label: string; readonly item: T | undefined }
  /** «Run Covering Tests (N)»: N counts every covering test, [items] are the ones Test Explorer can run. */
  | { readonly kind: 'run'; readonly label: string; readonly items: readonly T[] }
  | { readonly kind: 'none'; readonly label: string };

/**
 * A mutant's «Tests» list (spec S9, criterion 22; `KI:TestoMutationActions.kt:338-352`, texts `B:216-219`): Killed By,
 * then Covered By and a run of the covering tests, each section only with tests; else that none are known.
 */
export function testsMenu<T>(tests: MutantTests, itemOf: (test: MutantTest) => T | undefined): TestsMenuEntry<T>[] {
  const entry = (test: MutantTest): TestsMenuEntry<T> => ({ kind: 'test', label: `${test.fqcn}::${test.method}`, item: itemOf(test) });
  const entries: TestsMenuEntry<T>[] = [];
  if (tests.killing.length > 0) {
    entries.push({ kind: 'separator', label: 'Killed By' }, ...tests.killing.map(entry));
  }
  if (tests.covering.length > 0) {
    const items = tests.covering.flatMap((test) => {
      const item = itemOf(test);
      return item === undefined ? [] : [item];
    });
    entries.push(
      { kind: 'separator', label: 'Covered By' },
      ...tests.covering.map(entry),
      { kind: 'run', label: `Run Covering Tests (${String(tests.covering.length)})`, items: [...new Set(items)] },
    );
  }
  return entries.length > 0 ? entries : [{ kind: 'none', label: 'No Tests Known for This Mutant' }];
}

/** «Copy Mutation ID» (criterion 22; `KI:TestoMutationActions.kt:183-190`): the hashes of [mutants], one per line. */
export function mutationIds(mutants: readonly Mutant[]): string {
  return [...new Set(mutants)].map((mutant) => mutant.hash).join('\n');
}
