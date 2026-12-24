/** The run started last: the one the panel shows. A start that fails leaves none, so an older run still going does not take its place. */
export class LatestRun<T> {
  private run: T | undefined;

  /** Makes [start]'s run the latest; when [start] throws, there is no latest run and the error goes on to the caller. */
  start(start: () => T): T {
    this.run = undefined;
    const run = start();
    this.run = run;
    return run;
  }

  /** Whether [run] is the latest run. */
  is(run: T): boolean {
    return this.run === run;
  }

  /** The latest run, if any. */
  get(): T | undefined {
    return this.run;
  }
}
