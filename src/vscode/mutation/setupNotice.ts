import * as vscode from 'vscode';
import { NOTICE_ACTION_LABELS, RERUN_WITH_MUTATION_COMMAND, type NoticeAction } from '../../testo/infection/setupNotices';
import { CHECK_SETUP_COMMAND } from './mutationSetup';

/** What a notice button does; «Check Setup» runs the setup check unless given. */
export type NoticeHandlers = Partial<Record<NoticeAction, () => unknown>>;

/**
 * Shows [text] with the buttons of [actions] that can act (spec S13, criteria 16-18) and runs the one picked.
 * [rerunTarget] is the history row «Rerun with Mutation» reruns.
 */
export async function showSetupNotice(
  severity: 'info' | 'warning' | 'error',
  text: string,
  actions: readonly NoticeAction[],
  handlers: NoticeHandlers = {},
  rerunTarget?: unknown,
): Promise<void> {
  const all: NoticeHandlers = {
    checkSetup: () => vscode.commands.executeCommand(CHECK_SETUP_COMMAND),
    rerunWithMutation: () => vscode.commands.executeCommand(RERUN_WITH_MUTATION_COMMAND, rerunTarget),
    ...handlers,
  };
  const available = actions.filter((action) => all[action] !== undefined);
  const show = severity === 'error' ? vscode.window.showErrorMessage : severity === 'warning' ? vscode.window.showWarningMessage : vscode.window.showInformationMessage;
  const choice = await show(text, ...available.map((action) => NOTICE_ACTION_LABELS[action]));
  const picked = available.find((action) => NOTICE_ACTION_LABELS[action] === choice);
  if (picked !== undefined) {
    await all[picked]?.();
  }
}
