import type { PanelState } from './runModel';

/** Which toolbar buttons of the Tests view are enabled besides the three that always are (S12 criterion 3). */
export interface ToolbarState {
  readonly stop: boolean;
  readonly rerunFailed: boolean;
}

const PROBLEMS: ReadonlySet<string> = new Set(['failed', 'error', 'aborted']);

/**
 * The toolbar of run [run] (0 before any) in [state]. A replay disables both: the native Stop and Rerun Failed act on
 * the latest live run, not on the one shown.
 */
export function toolbarOf(run: number, state: PanelState, replay: boolean): ToolbarState {
  if (replay || run === 0) {
    return { stop: false, rerunFailed: false };
  }
  return {
    stop: state.verdict === undefined,
    rerunFailed: state.counters.some((counter) => PROBLEMS.has(counter.status) && counter.count > 0),
  };
}
