import * as vscode from 'vscode';
import type { Parser } from 'web-tree-sitter';
import { runLenses } from '../discovery/runLenses';
import { runPathsOf } from './runPaths';
import { readSettings } from './settings';
import type { SuiteConfigs } from './suiteConfigs';

/** The command a «Run …» lens calls with the workspace folder's URI and the lens's `RunScope`. */
export const RUN_SCOPE_COMMAND = 'testo.runScope';

/** «Run group …», «Run suite …» and «Run all» above `#[Group]`, `new SuiteConfig` and `new ApplicationConfig`. */
export class RunLensProvider implements vscode.CodeLensProvider {
  readonly onDidChangeCodeLenses: vscode.Event<void>;

  constructor(
    private readonly parser: Parser,
    private readonly configs: SuiteConfigs,
  ) {
    this.onDidChangeCodeLenses = configs.onDidClear;
  }

  provideCodeLenses(document: vscode.TextDocument): vscode.CodeLens[] {
    const folder = vscode.workspace.getWorkspaceFolder(document.uri);
    if (folder === undefined) {
      return [];
    }
    const lenses = runLenses({
      file: document.uri.fsPath,
      source: document.getText(),
      parser: this.parser,
      runDirectory: runPathsOf(folder, readSettings(folder.uri)).cwd,
      config: this.configs.reachOf(folder),
    });
    return lenses.map(
      (lens) =>
        new vscode.CodeLens(new vscode.Range(lens.line, 0, lens.line, 0), {
          title: lens.title,
          command: RUN_SCOPE_COMMAND,
          arguments: [folder.uri, lens.scope],
        }),
    );
  }
}
