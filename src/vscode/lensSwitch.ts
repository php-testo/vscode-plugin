import * as vscode from 'vscode';
import { lensShown } from '../testo/editorSettings';

/** The keys that switch Testo's lenses, without `testo.` (spec S13, criterion 1). */
export type LensKey = 'codeLens.run' | 'codeLens.history' | 'codeLens.coveringTests';

const PHP_FILES: vscode.DocumentSelector = { language: 'php', scheme: 'file' };

/**
 * Registers [provider] for PHP files behind `testo.<key>`: no lens in a document whose folder turned it off, and the
 * open editors redraw when the key changes (spec S13, criterion 2).
 */
export function registerSwitchedLens(provider: vscode.CodeLensProvider, key: LensKey): vscode.Disposable[] {
  const changed = new vscode.EventEmitter<void>();
  const switched: vscode.CodeLensProvider = {
    onDidChangeCodeLenses: changed.event,
    provideCodeLenses: (document, token) =>
      lensShown(vscode.workspace.getConfiguration('testo', document.uri).get<unknown>(key)) ? provider.provideCodeLenses(document, token) : [],
  };
  return [
    new vscode.Disposable(() => {
      changed.dispose();
    }),
    ...(provider.onDidChangeCodeLenses === undefined ? [] : [provider.onDidChangeCodeLenses(() => { changed.fire(); })]),
    vscode.workspace.onDidChangeConfiguration((event) => {
      if (event.affectsConfiguration(`testo.${key}`)) {
        changed.fire();
      }
    }),
    vscode.languages.registerCodeLensProvider(PHP_FILES, switched),
  ];
}
