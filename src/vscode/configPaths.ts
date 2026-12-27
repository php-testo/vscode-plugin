import * as fs from 'node:fs';
import * as vscode from 'vscode';
import type { Parser } from 'web-tree-sitter';
import { debounce } from '../coalesce';
import {
  configPathAt,
  configPaths,
  missingPathMessage,
  outsidePathMessage,
  pathCandidates,
  pathCompletion,
  pathTargets,
  type ConfigPath,
  type DirectoryEntry,
} from '../discovery/configPaths';
import { RUN_DIRECTORY_SETTINGS } from '../testo/workingDirectory';
import { runPathsOf } from './runPaths';
import { readSettings } from './settings';

const PHP_FILES: vscode.DocumentSelector = [{ language: 'php', scheme: 'file' }];

/**
 * Paths in `FinderConfig` include/exclude and `SuiteConfig` location lists (spec S19, criteria 5–8) and in
 * `#[TestRectorFixtures]` (spec S24, criteria 7–10): a link to each one that exists (a folder reveals itself in the
 * Explorer), folders and files offered inside the string, and Testo's warning on each one that does not, checked again
 * when files appear or go, or that lies outside the run directory.
 */
export function registerConfigPaths(parser: Parser): vscode.Disposable[] {
  const pathsOf = (document: vscode.TextDocument): ConfigPath[] => {
    const folder = document.uri.scheme === 'file' && document.languageId === 'php' ? vscode.workspace.getWorkspaceFolder(document.uri) : undefined;
    return folder === undefined
      ? []
      : configPaths(document.getText(), parser, { file: document.uri.fsPath, runDirectory: runPathsOf(folder, readSettings(folder.uri)).cwd });
  };
  const collection = vscode.languages.createDiagnosticCollection('testo.configPaths');
  const check = (document: vscode.TextDocument): void => {
    const { missing, outside } = pathTargets(pathsOf(document), kindAt);
    collection.set(document.uri, [
      ...missing.map((each) => warning(document, each, missingPathMessage(fsPath(each.path)))),
      ...outside.map((each) => warning(document, each, outsidePathMessage(fsPath(each.path), fsPath(each.within)))),
    ]);
  };
  const checkAll = debounce(() => { vscode.workspace.textDocuments.forEach(check); }, 300);
  const watcher = vscode.workspace.createFileSystemWatcher('**', false, true, false);
  vscode.workspace.textDocuments.forEach(check);
  return [
    new vscode.Disposable(() => { collection.dispose(); }),
    watcher,
    watcher.onDidCreate(checkAll),
    watcher.onDidDelete(checkAll),
    vscode.workspace.onDidOpenTextDocument(check),
    vscode.workspace.onDidChangeTextDocument((event) => { check(event.document); }),
    vscode.workspace.onDidCloseTextDocument((document) => { collection.delete(document.uri); }),
    // Entries resolve against the folder's run directory: follow it (#752).
    vscode.workspace.onDidChangeConfiguration((event) => {
      vscode.workspace.textDocuments
        .filter((document) => RUN_DIRECTORY_SETTINGS.some((key) => event.affectsConfiguration(`testo.${key}`, document.uri)))
        .forEach(check);
    }),
    vscode.languages.registerDocumentLinkProvider(PHP_FILES, {
      provideDocumentLinks: (document) =>
        pathTargets(pathsOf(document), kindAt).links.map((each) => {
          const target = vscode.Uri.file(each.path);
          const link = new vscode.DocumentLink(rangeOf(document, each), each.directory ? revealCommand(target) : target);
          link.tooltip = each.directory ? 'Reveal in Explorer' : 'Open file';
          return link;
        }),
    }),
    vscode.languages.registerCompletionItemProvider(PHP_FILES, { provideCompletionItems: (document, position) => pathItems(document, position, pathsOf(document)) }, "'", '"', '/'),
  ];
}

async function pathItems(document: vscode.TextDocument, position: vscode.Position, paths: readonly ConfigPath[]): Promise<vscode.CompletionItem[]> {
  const offset = document.offsetAt(position);
  const entry = configPathAt(paths, offset);
  if (entry === undefined) {
    return [];
  }
  const completion = pathCompletion(entry, document.getText(), offset);
  const range = rangeOf(document, completion.replace);
  const listing = await vscode.workspace.fs.readDirectory(vscode.Uri.file(completion.directory)).then(
    (found) => found.map(([name, type]): DirectoryEntry => ({ name, directory: (type & vscode.FileType.Directory) !== 0 })),
    () => [],
  );
  return pathCandidates(completion, listing).map((each) => {
    const item = new vscode.CompletionItem(each.name, each.directory ? vscode.CompletionItemKind.Folder : vscode.CompletionItemKind.File);
    item.range = range;
    return item;
  });
}

function warning(document: vscode.TextDocument, span: { readonly start: number; readonly end: number }, message: string): vscode.Diagnostic {
  const diagnostic = new vscode.Diagnostic(rangeOf(document, span), message, vscode.DiagnosticSeverity.Warning);
  diagnostic.source = 'Testo';
  return diagnostic;
}

function fsPath(path: string): string {
  return vscode.Uri.file(path).fsPath;
}

/** What lies at [path]: a file, a directory, or nothing. */
function kindAt(path: string): 'file' | 'directory' | undefined {
  const stat = fs.statSync(path, { throwIfNoEntry: false });
  return stat === undefined ? undefined : stat.isDirectory() ? 'directory' : 'file';
}

/** A link target that reveals [folder] in the Explorer: a link to a folder's own URI opens nothing (spec S19, assumption 5). */
function revealCommand(folder: vscode.Uri): vscode.Uri {
  return vscode.Uri.parse(`command:revealInExplorer?${encodeURIComponent(JSON.stringify([folder]))}`);
}

function rangeOf(document: vscode.TextDocument, span: { readonly start: number; readonly end: number }): vscode.Range {
  return new vscode.Range(document.positionAt(span.start), document.positionAt(span.end));
}
