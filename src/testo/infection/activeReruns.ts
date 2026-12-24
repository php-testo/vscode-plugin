/** What [ActiveReruns] needs of a rerun: `rerunLaunch.ts` `MutantRerun`. */
export interface HeldRerun {
  readonly holdsProcess: boolean;
  stop(): Promise<void>;
}

/** What the Mutations view shows of a kept run's rerun: Stop instead of Rerun, and the mutants being rerun. */
export interface RerunState {
  /** A rerun goes on, or its stop went unconfirmed and its process may still run: Stop is offered, Rerun is not. */
  readonly rerunning: boolean;
  readonly marks: ReadonlySet<string>;
}

interface Entry<R> {
  readonly rerun: R;
  readonly marks: ReadonlySet<string>;
  /** Ended with its process held: kept for Stop until the process is released. */
  held: boolean;
}

const IDLE: RerunState = { rerunning: false, marks: new Set() };

/**
 * The reruns of the Mutations view by kept run folder, one at a time each (spec S9, criteria 9, 18): a rerun whose stop
 * went unconfirmed stays until its process is released, so Stop can try again and no second Infection starts beside it
 * (`KI:TestoMutationService.kt:330`, `KI:TestoMutationModel.kt:230-236`).
 */
export class ActiveReruns<R extends HeldRerun> {
  private readonly entries = new Map<string, Entry<R>>();

  /** Records [rerun] of the kept run in [dir] over the mutants [marks]; false while another one of it is held. */
  start(dir: string, rerun: R, marks: ReadonlySet<string>): boolean {
    if (this.entries.has(dir)) {
      return false;
    }
    this.entries.set(dir, { rerun, marks, held: false });
    return true;
  }

  /** Whether a rerun of [dir] is recorded, so a new one would be refused. */
  has(dir: string): boolean {
    return this.entries.has(dir);
  }

  /** [rerun] finished: forgotten, or kept without marks while it holds its process. */
  end(dir: string, rerun: R): void {
    const entry = this.entries.get(dir);
    if (entry?.rerun !== rerun) {
      return;
    }
    if (rerun.holdsProcess) {
      entry.held = true;
    } else {
      this.entries.delete(dir);
    }
  }

  /** The process of [rerun] is gone: it is forgotten. */
  released(dir: string, rerun: R): void {
    if (this.entries.get(dir)?.rerun === rerun) {
      this.entries.delete(dir);
    }
  }

  /** Stops the rerun of [dir], or tries again after an unconfirmed stop; false when there is none. */
  stop(dir: string): boolean {
    const entry = this.entries.get(dir);
    void entry?.rerun.stop();
    return entry !== undefined;
  }

  /** What the view shows for the kept run in [dir]. */
  state(dir: string | undefined): RerunState {
    const entry = dir === undefined ? undefined : this.entries.get(dir);
    return entry === undefined ? IDLE : { rerunning: true, marks: entry.held ? new Set() : entry.marks };
  }
}
