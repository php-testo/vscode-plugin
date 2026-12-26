/**
 * Returns a request for [work]: the first request hands one run of [work] to [schedule], and later requests made
 * before that run starts add nothing. A request made once the run has started schedules another one.
 */
export function coalesce(work: () => void, schedule: (task: () => void) => void): () => void {
  let pending = false;
  return () => {
    if (pending) {
      return;
    }
    pending = true;
    schedule(() => {
      pending = false;
      work();
    });
  };
}

/** Returns a request for [work]: one run, [ms] after the last of the requests made in a row. */
export function debounce(work: () => void, ms: number): () => void {
  let timer: ReturnType<typeof setTimeout> | undefined;
  return () => {
    if (timer !== undefined) {
      clearTimeout(timer);
    }
    timer = setTimeout(() => {
      timer = undefined;
      work();
    }, ms);
  };
}
