import * as path from 'node:path';
import * as vscode from 'vscode';
import { newNonce, panelHtml } from '../panel/html';
import { defaultFolder, folderTarget } from './configForm';

// What the Settings view (spec S12, 19–24) and «Infection Options» (spec S17) share: their page, the folder they show,
// the write of an edit to the folder settings and the refused edits a change made elsewhere drops.

/** Loads the page of a folder's settings into [webview]; [root] is the id the page script draws in. */
export function loadSettingsPage(webview: vscode.Webview, extensionUri: vscode.Uri, root: 'settings' | 'infection-options'): void {
  webview.options = {
    enableScripts: true,
    localResourceRoots: [vscode.Uri.joinPath(extensionUri, 'dist'), vscode.Uri.joinPath(extensionUri, 'media')],
  };
  const uri = (...segments: string[]): string => webview.asWebviewUri(vscode.Uri.joinPath(extensionUri, ...segments)).toString();
  webview.html = panelHtml({
    cspSource: webview.cspSource,
    nonce: newNonce(),
    script: uri('dist', 'settings.js'),
    styles: [uri('dist', 'codicon.css'), uri('media', 'settings', 'settings.css')],
    root,
  });
}

export function workspaceFolders(): readonly vscode.WorkspaceFolder[] {
  return vscode.workspace.workspaceFolders ?? [];
}

/** The [picked] folder while it is open, else the active editor's folder, else the first (`S12:` criterion 20). */
export function shownFolderOf(picked: string | undefined): vscode.WorkspaceFolder | undefined {
  const all = workspaceFolders();
  const wanted = picked ?? defaultFolder();
  return all.find((folder) => folder.uri.toString() === wanted) ?? all[0];
}

/** Writes [value] to `testo.<key>` of [folder] (undefined removes it); the reason when the write fails (`S12:` 21, 22). */
export async function writeFolderSetting(folder: vscode.WorkspaceFolder, key: string, value: unknown): Promise<string | undefined> {
  try {
    await vscode.workspace.getConfiguration('testo', folder.uri).update(key, value, folderTarget());
    return undefined;
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
}

/** Drops each refused edit of [problems], by folder URI, whose key [event] changed elsewhere (`S12:` criterion 23). */
export function dropChangedProblems(problems: ReadonlyMap<string, Partial<Record<string, unknown>>>, event: vscode.ConfigurationChangeEvent): void {
  for (const [uri, each] of problems) {
    for (const key of Object.keys(each)) {
      if (event.affectsConfiguration(`testo.${key}`, vscode.Uri.parse(uri))) {
        Reflect.deleteProperty(each, key);
      }
    }
  }
}

/** Opens the run file of [folder]'s preset at [relativePath], as «All options…» does (S14, criterion 24). */
export async function openPresetFile(folder: vscode.WorkspaceFolder, relativePath: string): Promise<void> {
  try {
    await vscode.window.showTextDocument(vscode.Uri.file(path.join(folder.uri.fsPath, relativePath)));
  } catch (error) {
    // The file may be gone a moment before the watcher reports it.
    void vscode.window.showErrorMessage(`Testo: ${relativePath} could not be opened: ${error instanceof Error ? error.message : String(error)}`);
  }
}
