import type { MutationRunResult } from './launch';
import { failedText, finishedText, mutationTitle } from './model';
import { unconfirmedText } from './process';
import { adapterMissing } from './setupChecks';
import type { NoticeAction } from './setupNotices';

const ADAPTER_MISSING = 'The Testo adapter testo/bridge-infection is missing.';

/** What the user hears when a mutation run ends, and what the view tells of a failed one. */
export interface EndNotice {
  readonly severity: 'info' | 'warning' | 'error';
  readonly text: string;
  /** A run that failed before its first mutant (criterion 12): the view's message, and whether it left the history. */
  readonly failure?: { readonly detail: string; readonly discarded: boolean };
  /** The buttons of a run that failed before its first mutant (spec S13, criterion 18). */
  readonly actions?: readonly NoticeAction[];
}

/**
 * The notice of an ended mutation run titled [title] (spec S9, criteria 9, 11, 12; `B:182-185,300`; spec S13, criterion 18): its score or
 * «Stopped», a stop that could not be confirmed, or why it ended before mutating anything.
 */
export function endNotice(result: MutationRunResult, title: string): EndNotice {
  const { run, info, outcome, fate } = result;
  if (outcome.kind === 'unconfirmed') {
    return { severity: 'warning', text: unconfirmedText(outcome.reason) };
  }
  if (fate === 'discard') {
    const reason = info.failureReason ?? failedText(info.exitCode);
    const detail = adapterMissing(run.log()) ? `${reason} ${ADAPTER_MISSING}` : reason;
    return { severity: 'error', text: detail, failure: { detail, discarded: true }, actions: ['showOutput', 'checkSetup'] };
  }
  return { severity: 'info', text: `${mutationTitle(title)}. ${finishedText(run, info.stopped)}` };
}
