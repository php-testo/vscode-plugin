import * as vscode from 'vscode';
import type { Parser } from 'web-tree-sitter';
import { GROUP_NAME_INSPECTION, groupNameProblems } from '../discovery/groupNames';
import { readEditorSettings } from '../testo/editorSettings';

const SETTING = 'testo.diagnostics.groupNames';

/** Warnings on `#[Group]` names in open PHP documents while `testo.diagnostics.groupNames` is on (spec S8, criteria 10–13). */
export function registerGroupNameDiagnostics(parser: Parser): vscode.Disposable[] {
  const collection = vscode.languages.createDiagnosticCollection('testo.groupNames');
  const check = (document: vscode.TextDocument): void => {
    if (document.languageId !== 'php' || (document.uri.scheme !== 'file' && document.uri.scheme !== 'untitled')) {
      return;
    }
    if (!enabled(document.uri)) {
      collection.delete(document.uri);
      return;
    }
    collection.set(document.uri, groupNameProblems(document.getText(), parser).map((problem) => {
      const range = new vscode.Range(document.positionAt(problem.start), document.positionAt(problem.end));
      const diagnostic = new vscode.Diagnostic(range, problem.message, vscode.DiagnosticSeverity.Warning);
      diagnostic.source = 'Testo';
      diagnostic.code = GROUP_NAME_INSPECTION;
      return diagnostic;
    }));
  };
  vscode.workspace.textDocuments.forEach(check);
  return [
    new vscode.Disposable(() => { collection.dispose(); }),
    vscode.workspace.onDidOpenTextDocument(check),
    vscode.workspace.onDidChangeTextDocument((event) => { check(event.document); }),
    vscode.workspace.onDidCloseTextDocument((document) => { collection.delete(document.uri); }),
    vscode.workspace.onDidChangeConfiguration((event) => {
      if (event.affectsConfiguration(SETTING)) {
        vscode.workspace.textDocuments.forEach(check);
      }
    }),
  ];
}

function enabled(uri: vscode.Uri): boolean {
  const configuration = vscode.workspace.getConfiguration('testo', uri);
  return readEditorSettings({ groupNames: configuration.get<unknown>('diagnostics.groupNames') }).groupNames;
}
