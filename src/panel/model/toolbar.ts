import type { PanelState } from './runModel';

/** Which toolbar buttons of the Tests view are enabled besides the ones that always are (S12 criterion 3, S13 criterion 7). */
export interface ToolbarState {
  readonly stop: boolean;
  readonly rerunFailed: boolean;
  /** The Rerun split button: the shown run is complete, live or replayed. */
  readonly rerun: boolean;
}

const PROBLEMS: ReadonlySet<string> = new Set(['failed', 'error', 'aborted']);

/**
 * The toolbar of run [run] (0 before any) in [state]. A replay disables Stop and Rerun Failed: the native commands
 * act on the latest live run, not on the one shown. A replay is refused while a run goes on and a new run replaces
 * it, so a complete shown run also means that no run is in progress.
 */
export function toolbarOf(run: number, state: PanelState, replay: boolean): ToolbarState {
  const complete = run !== 0 && state.verdict !== undefined;
  if (replay || run === 0) {
    return { stop: false, rerunFailed: false, rerun: complete };
  }
  return {
    stop: !complete,
    rerunFailed: state.counters.some((counter) => PROBLEMS.has(counter.status) && counter.count > 0),
    rerun: complete,
  };
}
