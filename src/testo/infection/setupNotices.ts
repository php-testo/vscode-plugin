/**
 * The command «Rerun with Mutation» runs (spec S13, criterion 8): it takes the history row to rerun, a
 * `ListedRun` (`{ id, path, manifest }`), and reruns it with the Mutation profile.
 */
export const RERUN_WITH_MUTATION_COMMAND = 'testo.rerun.mutation';

/** A button of a mutation notice that leads to the setup or past it (spec S13, criteria 16-18). */
export type NoticeAction = 'rerunWithMutation' | 'checkSetup' | 'showOutput';

export const NOTICE_ACTION_LABELS: Readonly<Record<NoticeAction, string>> = {
  rerunWithMutation: 'Rerun with Mutation',
  checkSetup: 'Check Setup',
  showOutput: 'Show Output',
};

/** A mutation notice and the buttons it offers; an error with none is a plain message. */
export interface SetupNotice {
  readonly severity: 'warning' | 'error';
  readonly text: string;
  readonly actions: readonly NoticeAction[];
}

/** A readiness hint of spec S9, criterion 3, which used to be an information toast (criterion 16). */
export function readinessNotice(text: string): SetupNotice {
  return { severity: 'warning', text, actions: ['rerunWithMutation', 'checkSetup'] };
}

/** A Mutation profile run whose coverage run started no Testo process, which used to end silently (criterion 17). */
export const NO_PROCESS_NOTICE: SetupNotice = {
  severity: 'warning',
  text: 'Mutation testing did not start: the coverage run started no Testo process. Test Results says why.',
  actions: ['checkSetup'],
};
