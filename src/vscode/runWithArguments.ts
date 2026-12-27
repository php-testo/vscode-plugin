import * as vscode from 'vscode';
import { freeArguments } from '../testo/commandLine';
import type { ProfileKind } from '../testo/profiles';
import { argumentsBoxTitle, argumentsText, type RunScope } from '../testo/runScope';

/** The workspace state key of the last arguments typed. */
const LAST_ARGUMENTS = 'testo.runWithArguments.last';

/**
 * What an extension test answers in place of the input box and the folder pick; [prefill] replaces the last arguments
 * in the input box, for a repeat from the history, and [kind] runs them in a kind other than Run (spec S21, criterion 4).
 */
export interface RunWithArgumentsAnswers {
  readonly text?: string;
  readonly folder?: vscode.Uri;
  readonly prefill?: string;
  readonly kind?: ProfileKind;
}

/** What a run with arguments did, for the extension tests: the text the input box showed, and what ran where. */
export interface RunWithArgumentsResult {
  readonly prefilled: string;
  readonly arguments: readonly string[];
  readonly folder: vscode.Uri;
}

/**
 * Repeats a run with arguments from the history through the input box, filled with its arguments: a run imported from
 * a zip must not run arguments the user has not seen (S8.5 review 4). In [kind], the box names it (spec S21, criterion 4).
 */
export async function repeatWithArguments(folder: vscode.WorkspaceFolder, args: readonly string[], kind: ProfileKind): Promise<void> {
  const answers: RunWithArgumentsAnswers = { prefill: argumentsText(args), folder: folder.uri, kind };
  await vscode.commands.executeCommand('testo.runWithArguments', answers);
}

/** «Testo: Run with Arguments…» (spec S8, criterion 16): one folder run whole with the arguments typed. */
export function registerRunWithArguments(
  state: vscode.Memento,
  runScope: (folder: vscode.WorkspaceFolder, scope: RunScope, kind: ProfileKind) => Promise<void>,
): vscode.Disposable {
  return vscode.commands.registerCommand('testo.runWithArguments', async (answers?: RunWithArgumentsAnswers) => {
    const prefilled = state.get<unknown>(LAST_ARGUMENTS);
    const last = answers?.prefill ?? (typeof prefilled === 'string' ? prefilled : '');
    const kind = answers?.kind ?? 'run';
    const text =
      answers?.text ??
      (await vscode.window.showInputBox({ title: argumentsBoxTitle(kind), prompt: 'Arguments after testo run', value: last }));
    if (text === undefined) {
      return undefined;
    }
    const folder = await folderOf(answers?.folder);
    if (folder === undefined) {
      return undefined;
    }
    await state.update(LAST_ARGUMENTS, text);
    const args = freeArguments(text);
    await runScope(folder, { kind: 'arguments', arguments: args }, kind);
    return { prefilled: last, arguments: args, folder: folder.uri } satisfies RunWithArgumentsResult;
  });
}

async function folderOf(answer: vscode.Uri | undefined): Promise<vscode.WorkspaceFolder | undefined> {
  if (answer !== undefined) {
    return vscode.workspace.getWorkspaceFolder(answer);
  }
  const folders = vscode.workspace.workspaceFolders ?? [];
  return folders.length === 1 ? folders[0] : await vscode.window.showWorkspaceFolderPick({ placeHolder: 'The folder to run Testo in' });
}
