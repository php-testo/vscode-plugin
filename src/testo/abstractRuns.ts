import { normalizePath, testId, type TestLocation } from './locationHint';

/** How a test ended. */
export type Outcome = 'passed' | 'failed' | 'errored' | 'skipped';

/** Worse first: the order an abstract test's copies are judged in (spec S2, criterion 24). */
const SEVERITY: Record<Outcome, number> = { failed: 3, errored: 2, passed: 1, skipped: 0 };

/**
 * What Testo runs for a requested item at [location] (spec S2, criterion 23). An item of an abstract class runs as its
 * [copies] in the subclasses, since Testo scans only the `--path` files. [childCopies] holds, per child of the item, the
 * copies of an abstract class or undefined for any other child: the item runs itself and those copies, and only the
 * copies when every child is abstract, since Testo then finds no test in the file and fails the run.
 */
export function runTargetsOf(
  location: TestLocation,
  copies: readonly TestLocation[] | undefined,
  childCopies: readonly (readonly TestLocation[] | undefined)[],
): TestLocation[] {
  if (copies !== undefined) {
    return [...copies];
  }
  const abstract = childCopies.filter((child) => child !== undefined);
  const onlyAbstract = childCopies.length > 0 && abstract.length === childCopies.length;
  return [...(onlyAbstract ? [] : [location]), ...abstract.flat()];
}

/**
 * [targets] without a repeat and without one that another target already runs (its file, its class, its method): a
 * second selector of a test would start a process of its own and run the test twice.
 */
export function distinctTargets(targets: readonly TestLocation[]): TestLocation[] {
  const unique = [...new Map(targets.map((target) => [testId(target), target])).values()];
  return unique.filter((target) => !unique.some((other) => other !== target && covers(other, target)));
}

/** Whether running [outer], another target than [inner], also runs it: it is the file, class or method of [inner]. */
function covers(outer: TestLocation, inner: TestLocation): boolean {
  if (normalizePath(outer.path) !== normalizePath(inner.path) || outer.coordinates !== undefined || outer.kind !== undefined) {
    return false;
  }
  if (outer.symbol === undefined) {
    return true;
  }
  if (outer.symbol !== inner.symbol) {
    return false;
  }
  return outer.member === undefined || outer.member === inner.member;
}

/** The worst of [outcomes]; undefined when there is none. */
export function worstOutcome(outcomes: readonly Outcome[]): Outcome | undefined {
  let worst: Outcome | undefined;
  for (const outcome of outcomes) {
    if (worst === undefined || SEVERITY[outcome] > SEVERITY[worst]) {
      worst = outcome;
    }
  }
  return worst;
}

/** The outcomes of a run's copies, gathered for the abstract items they stand for. */
export class CopyOutcomes {
  private readonly recorded = new Map<string, Outcome>();

  /** [copies]: per abstract item id, the ids of its copies in the subclasses. */
  constructor(private readonly copies: ReadonlyMap<string, readonly string[]>) {}

  record(id: string, outcome: Outcome): void {
    this.recorded.set(id, outcome);
  }

  /** Per abstract item whose every copy reported, the worst outcome among them; a stopped run judges no other. */
  worst(): Map<string, Outcome> {
    const worst = new Map<string, Outcome>();
    for (const [item, copyIds] of this.copies) {
      const outcomes = copyIds.flatMap((id) => this.outcomeOf(id) ?? []);
      const outcome = worstOutcome(outcomes);
      if (outcome !== undefined && outcomes.length === copyIds.length) {
        worst.set(item, outcome);
      }
    }
    return worst;
  }

  /**
   * The worst outcome of copy [id] and of the items under it (`<id>:<data set>`, `<id>@<kind>`): Testo reports a test
   * with a provider as a suite and only its data sets as tests.
   */
  private outcomeOf(id: string): Outcome | undefined {
    const own = [...this.recorded].filter(([recorded]) => recorded === id || recorded.startsWith(`${id}:`) || recorded.startsWith(`${id}@`));
    return worstOutcome(own.map(([, outcome]) => outcome));
  }
}
