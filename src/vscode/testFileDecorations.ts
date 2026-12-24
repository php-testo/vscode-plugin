import { existsSync, readFileSync } from 'node:fs';
import * as path from 'node:path';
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
  /** One watcher per workspace folder on its Testo executable, which the PHP file watcher does not see. */
  private executableWatchers: vscode.Disposable[] = [];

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
          this.watchExecutables();
          this.refreshAll();
        }
      }),
      vscode.workspace.onDidChangeWorkspaceFolders(() => {
        this.watchExecutables();
        this.refreshAll();
      }),
    );
    this.watchExecutables();
  }

  provideFileDecoration(uri: vscode.Uri): vscode.FileDecoration | undefined {
    const badged = this.badged(uri);
    this.states.set(uri.fsPath, badged);
    return badged ? new vscode.FileDecoration(TEST_FILE_BADGE.badge, TEST_FILE_BADGE.tooltip) : undefined;
  }

  dispose(): void {
    for (const disposable of [...this.disposables, ...this.executableWatchers]) {
      disposable.dispose();
    }
  }

  /** Watches where each folder's executable is now: Testo installed later makes the folder configured (criterion 14). */
  private watchExecutables(): void {
    for (const watcher of this.executableWatchers) {
      watcher.dispose();
    }
    this.executableWatchers = (vscode.workspace.workspaceFolders ?? []).flatMap((folder) => {
      const executable = executableOf(folder);
      const watcher = vscode.workspace.createFileSystemWatcher(
        new vscode.RelativePattern(vscode.Uri.file(path.dirname(executable)), path.basename(executable)),
        false,
        true,
        false,
      );
      return [watcher, watcher.onDidCreate(() => { this.refreshAll(); }), watcher.onDidDelete(() => { this.refreshAll(); })];
    });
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
    return hasTestFileBadge(
      {
        path: uri.fsPath,
        enabled: readEditorSettings({ testFiles: setting }).testFiles,
        configured: () => testoConfigured(executableOf(folder), this.configs.reachOf(folder)?.configFile, existsSync),
        rules: this.configs.rulesFor(uri.fsPath),
        source: () => readSource(uri),
      },
      this.parser,
    );
  }
}

function executableOf(folder: vscode.WorkspaceFolder): string {
  return runPathsOf(folder, readSettings(folder.uri)).executable;
}

/**
 * The text of [uri] on disk; undefined when it cannot be read. Not an open document's unsaved text: the badge follows
 * the file the watcher announces, so it has one source.
 */
function readSource(uri: vscode.Uri): string | undefined {
  try {
    return readFileSync(uri.fsPath, 'utf8');
  } catch {
    return undefined;
  }
}
