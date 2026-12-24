import { existsSync, readFileSync } from 'node:fs';
import * as vscode from 'vscode';
import type { Parser } from 'web-tree-sitter';
import { readEditorSettings } from '../testo/editorSettings';
import { BadgeStates, hasTestFileBadge, TEST_FILE_BADGE, testoConfigured } from '../testo/testFileBadge';
import { runPathsOf } from './runPaths';
import { readSettings } from './settings';
import type { SuiteConfigs } from './suiteConfigs';

/** The settings a badge depends on: the switch, and where the executable and the config file are. */
const SETTINGS = ['testo.decorations.testFiles', 'testo.executable', 'testo.config', 'testo.workingDirectory'];

/** The «T» badge of Testo test files in the Explorer (spec S8, criteria 14, 15): a thin adapter over testFileBadge. */
export class TestFileDecorations implements vscode.FileDecorationProvider, vscode.Disposable {
  private readonly changed = new vscode.EventEmitter<vscode.Uri | vscode.Uri[] | undefined>();
  readonly onDidChangeFileDecorations = this.changed.event;
  private readonly states = new BadgeStates();
  private readonly disposables: { dispose(): void }[] = [this.changed];

  constructor(
    private readonly parser: Parser,
    private readonly configs: SuiteConfigs,
  ) {
    const watcher = vscode.workspace.createFileSystemWatcher('**/*.php');
    const recheck = (uri: vscode.Uri): void => {
      if (this.states.set(uri.fsPath, this.badged(uri))) {
        this.changed.fire(uri);
      }
    };
    this.disposables.push(
      watcher,
      watcher.onDidCreate(recheck),
      watcher.onDidChange(recheck),
      watcher.onDidDelete((uri) => {
        if (this.states.remove(uri.fsPath)) {
          this.changed.fire(uri);
        }
      }),
      configs.onDidClear(() => { this.refreshAll(); }),
      vscode.workspace.onDidChangeConfiguration((event) => {
        if (SETTINGS.some((setting) => event.affectsConfiguration(setting))) {
          this.refreshAll();
        }
      }),
      vscode.workspace.onDidChangeWorkspaceFolders(() => { this.refreshAll(); }),
    );
  }

  provideFileDecoration(uri: vscode.Uri): vscode.FileDecoration | undefined {
    const badged = this.badged(uri);
    this.states.set(uri.fsPath, badged);
    return badged ? new vscode.FileDecoration(TEST_FILE_BADGE.badge, TEST_FILE_BADGE.tooltip) : undefined;
  }

  dispose(): void {
    for (const disposable of this.disposables) {
      disposable.dispose();
    }
  }

  /** Every file is decorated again. */
  private refreshAll(): void {
    this.states.clear();
    this.changed.fire(undefined);
  }

  private badged(uri: vscode.Uri): boolean {
    const folder = uri.scheme === 'file' ? vscode.workspace.getWorkspaceFolder(uri) : undefined;
    if (folder === undefined) {
      return false;
    }
    const setting = vscode.workspace.getConfiguration('testo', uri).get<unknown>('decorations.testFiles');
    const executable = runPathsOf(folder, readSettings(folder.uri)).executable;
    return hasTestFileBadge(
      {
        path: uri.fsPath,
        enabled: readEditorSettings({ testFiles: setting }).testFiles,
        configured: testoConfigured(executable, this.configs.reachOf(folder)?.configFile, existsSync),
        rules: this.configs.rulesFor(uri.fsPath),
        source: () => readSource(uri),
      },
      this.parser,
    );
  }
}

/** The text of [uri]: of its open document, else of the file; undefined when it cannot be read. */
function readSource(uri: vscode.Uri): string | undefined {
  const open = vscode.workspace.textDocuments.find((document) => document.uri.toString() === uri.toString());
  if (open !== undefined) {
    return open.getText();
  }
  try {
    return readFileSync(uri.fsPath, 'utf8');
  } catch {
    return undefined;
  }
}
