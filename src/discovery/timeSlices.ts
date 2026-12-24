/** How long one slice of start-up work may hold the extension host's thread before it yields (#529). */
export const SLICE_MS = 50;

/** The time and the way to yield; tests give a fake one. */
export interface SliceClock {
  now(): number;
  /** Lets the event loop run: messages from VS Code, timers, I/O. */
  pause(): Promise<void>;
}

/** The clock of the extension: wall time, and a yield to the event loop. */
export const REAL_CLOCK: SliceClock = {
  now: () => performance.now(),
  pause: () =>
    new Promise((resolve) => {
      setImmediate(resolve);
    }),
};

/** Runs [work] on each item in order, yielding whenever it has held the thread for [sliceMs]. */
export async function inSlices<T>(items: Iterable<T>, work: (item: T) => void, clock: SliceClock = REAL_CLOCK, sliceMs = SLICE_MS): Promise<void> {
  let start = clock.now();
  for (const item of items) {
    if (clock.now() - start >= sliceMs) {
      await clock.pause();
      start = clock.now();
    }
    work(item);
  }
}
