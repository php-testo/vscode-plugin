import type { TestLocation } from './locationHint';

/** How a test ended. */
export type Outcome = 'passed' | 'failed' | 'errored' | 'skipped';

/** Worse first: the order an abstract test's copies are judged in (spec S2, criterion 24). */
const SEVERITY: Record<Outcome, number> = { failed: 3, errored: 2, passed: 1, skipped: 0 };

/**
 * What Testo runs for a requested item at [location] (spec S2, criterion 23). An item of an abstract class runs as its
 * [copies] in the subclasses, since Testo scans only the `--path` files; a file also runs [childCopies], the copies of
 * the abstract classes it declares.
 */
export function runTargetsOf(
  location: TestLocation,
  copies: readonly TestLocation[] | undefined,
  childCopies: readonly (readonly TestLocation[])[],
): TestLocation[] {
  return copies === undefined ? [location, ...childCopies.flat()] : [...copies];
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

  /** Per abstract item with at least one copy that ran, the worst outcome among them. */
  worst(): Map<string, Outcome> {
    const worst = new Map<string, Outcome>();
    for (const [item, copyIds] of this.copies) {
      const outcome = worstOutcome(copyIds.flatMap((id) => this.recorded.get(id) ?? []));
      if (outcome !== undefined) {
        worst.set(item, outcome);
      }
    }
    return worst;
  }
}
