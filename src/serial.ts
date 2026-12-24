/**
 * Returns a queue: each task given to it starts once the one before it settled, and its promise settles with the
 * task's. A task that fails does not stop the ones after it.
 */
export function serial(): <T>(task: () => Promise<T>) => Promise<T> {
  let last: Promise<unknown> = Promise.resolve();
  return <T>(task: () => Promise<T>): Promise<T> => {
    const run = last.then(task);
    last = run.catch(() => undefined);
    return run;
  };
}
