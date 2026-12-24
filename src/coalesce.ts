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
