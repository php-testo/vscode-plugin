import { silentObserver, type RunObserver } from './runObserver';

/**
 * Counts the runs between their start and their end, whether or not their run folder could be made, so a replay is
 * refused during any of them (S7 criterion 14).
 */
export class RunsInProgress {
  private count = 0;

  /** Hears the start and the end of every run; give it to the runner next to the panel. */
  readonly observer: RunObserver = {
    ...silentObserver,
    runStarted: () => {
      this.count++;
    },
    runEnded: () => {
      this.count = Math.max(0, this.count - 1);
    },
  };

  get any(): boolean {
    return this.count > 0;
  }
}
