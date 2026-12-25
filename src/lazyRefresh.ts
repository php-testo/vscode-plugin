/** How long changes must stop before a result in sight is computed again. */
export const SETTLE_MS = 300;

/** What a {@link LazyRefresh} works with. */
export interface LazyRefreshHost<T> {
  /** Whether the result is in sight now. */
  readonly inSight: () => boolean;
  /** Computes a fresh result. */
  readonly compute: () => Promise<T>;
  /** Takes the result of the newest computation. */
  readonly apply: (result: T) => void;
  /** Runs [task] after [ms]; the returned function cancels it. */
  readonly delay: (task: () => void, ms: number) => () => void;
}

/**
 * A result computed again only while it is in sight: a burst of changes in sight computes it once they settle, a
 * change out of sight waits until it is in sight, and an older computation that ends late is dropped.
 */
export class LazyRefresh<T> {
  private generation = 0;
  private stale = true;
  private cancelSettle: (() => void) | undefined;

  constructor(private readonly host: LazyRefreshHost<T>) {}

  /** Something the result depends on changed. */
  changed(): void {
    this.stale = true;
    this.cancelSettle?.();
    this.cancelSettle = this.host.inSight()
      ? this.host.delay(() => {
          this.cancelSettle = undefined;
          this.seen();
        }, SETTLE_MS)
      : undefined;
  }

  /** The result came into sight, or is asked for: computes it if something changed since the last time. */
  seen(): void {
    if (this.stale && this.host.inSight()) {
      this.now().catch(() => undefined);
    }
  }

  /** Computes the result at once; rejects with the computation's failure, after which the result counts as stale. */
  async now(): Promise<void> {
    this.stale = false;
    this.cancelSettle?.();
    this.cancelSettle = undefined;
    const generation = ++this.generation;
    let result: T;
    try {
      result = await this.host.compute();
    } catch (error) {
      this.stale = true;
      throw error;
    }
    if (generation === this.generation) {
      this.host.apply(result);
    }
  }
}
