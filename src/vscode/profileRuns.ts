import * as vscode from 'vscode';

/**
 * Runs [include] (every test when undefined) with [profile] as its own button would, outside Test Explorer. The token
 * is one nobody cancels: Stop in Test Results ends the run through the run's own token, which the runner follows.
 */
export function runWithProfile(profile: vscode.TestRunProfile, include: readonly vscode.TestItem[] | undefined): Promise<void> {
  const cancellation = new vscode.CancellationTokenSource();
  const request = new vscode.TestRunRequest(include === undefined ? undefined : [...include], undefined, profile);
  return Promise.resolve(profile.runHandler(request, cancellation.token)).finally(() => {
    cancellation.dispose();
  });
}

/** Opens the declaration of [item] with the cursor at its start; nothing for an item without a file. */
export async function openTestItem(item: vscode.TestItem): Promise<void> {
  if (item.uri === undefined) {
    return;
  }
  const start = item.range?.start;
  await vscode.window.showTextDocument(item.uri, start === undefined ? {} : { selection: new vscode.Range(start, start) });
}
