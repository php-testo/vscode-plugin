import { relative } from 'node:path';
import * as vscode from 'vscode';
import { inScope } from '../discovery/fileScope';
import { readSettings } from './settings';
import type { TestTree } from './testTree';

/**
 * Keeps [tree] in step with saved PHP files, documents being edited, folders and the scope settings. A second watcher
 * on every path sees folders: the `**\/*.php` one sends nothing for them (spec S2, criterion 28).
 */
export function watchTree(tree: TestTree): vscode.Disposable[] {
  const disposables: vscode.Disposable[] = [];
  const files = vscode.workspace.createFileSystemWatcher('**/*.php');
  files.onDidCreate((uri) => void tree.changedOnDisk(uri), undefined, disposables);
  files.onDidChange((uri) => void tree.changedOnDisk(uri), undefined, disposables);
  files.onDidDelete(
    (uri) => {
      if (tree.isConfigFile(uri)) {
        void tree.discoverAll();
      } else {
        tree.remove(uri);
      }
    },
    undefined,
    disposables,
  );
  const paths = vscode.workspace.createFileSystemWatcher('**/*');
  paths.onDidCreate((uri) => void createdPath(tree, uri), undefined, disposables);
  paths.onDidDelete(
    (uri) => {
      if (!isPhp(uri)) {
        tree.removeFolder(uri);
      }
    },
    undefined,
    disposables,
  );
  vscode.workspace.onDidChangeTextDocument(
    (event) => {
      const { uri } = event.document;
      if (event.document.languageId !== 'php' || uri.scheme !== 'file') {
        return;
      }
      if (isInScope(uri)) {
        tree.update(uri, event.document.getText());
      } else {
        tree.remove(uri);
      }
    },
    undefined,
    disposables,
  );
  vscode.workspace.onDidChangeConfiguration(
    (event) => {
      const settings = ['include', 'exclude', 'config', 'cwd', 'executable'];
      if (settings.some((name) => event.affectsConfiguration(`testo.${name}`)) || event.affectsConfiguration('files.exclude')) {
        void tree.discoverAll();
      }
    },
    undefined,
    disposables,
  );
  return [files, paths, ...disposables];
}

async function createdPath(tree: TestTree, uri: vscode.Uri): Promise<void> {
  if (isPhp(uri)) {
    return;
  }
  const stat = await Promise.resolve(vscode.workspace.fs.stat(uri)).catch(() => undefined);
  const folder = vscode.workspace.getWorkspaceFolder(uri);
  if (folder === undefined || stat === undefined || (stat.type & vscode.FileType.Directory) === 0) {
    return;
  }
  // A folder created, or renamed here: its PHP files are read (spec S2, criterion 28), less `testo.exclude`, so a new
  // `vendor/` is not read file by file.
  const files = await vscode.workspace.findFiles(new vscode.RelativePattern(uri, '**/*.php'), readSettings(folder.uri).exclude);
  await Promise.all(files.map((file) => tree.changedOnDisk(file)));
}

/** The PHP files of [folder] that `testo.include` and `testo.exclude` let in. */
export async function filesOf(folder: vscode.WorkspaceFolder): Promise<vscode.Uri[]> {
  const settings = readSettings(folder.uri);
  return vscode.workspace.findFiles(new vscode.RelativePattern(folder, settings.include), settings.exclude);
}

function isPhp(uri: vscode.Uri): boolean {
  return uri.path.toLowerCase().endsWith('.php');
}

/** Whether `testo.include` and `testo.exclude` of the file's workspace folder let it in; outside every folder, no. */
export function isInScope(uri: vscode.Uri): boolean {
  const folder = vscode.workspace.getWorkspaceFolder(uri);
  return folder !== undefined && inScope(relative(folder.uri.fsPath, uri.fsPath), readSettings(folder.uri));
}
