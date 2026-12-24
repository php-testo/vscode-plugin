import * as vscode from 'vscode';
import { coalesce } from '../coalesce';
import { isTestoProject, type TestoMarkers } from '../testo/testoProject';

/** The context key every Testo view, welcome text and menu entry shows under. */
const ENABLED_KEY = 'testo.enabled';
/** Folders a project's own `testo.php` and composer files are never in. */
const DEPENDENCIES = '**/{vendor,node_modules}/**';
/** At most this many composer files are read: enough for a monorepo, cheap for a large workspace. */
const MAX_COMPOSER_FILES = 50;
const MARKER_GLOBS = ['**/testo.php', '**/composer.{json,lock}', '**/vendor/testo/testo/composer.json'];

/**
 * Keeps the Testo UI hidden outside Testo projects. [whenTesto] settles once the workspace is one: at once, or when a
 * `testo.php`, a composer file naming Testo or an installed Testo appears later.
 */
export class TestoGate implements vscode.Disposable {
  private readonly disposables: vscode.Disposable[] = [];
  private enabled = false;
  private enable: () => void = () => undefined;
  readonly whenTesto = new Promise<void>((resolve) => {
    this.enable = resolve;
  });

  async start(): Promise<void> {
    if (await this.check()) {
      return;
    }
    void vscode.commands.executeCommand('setContext', ENABLED_KEY, false);
    const recheck = coalesce(
      () => {
        void this.check();
      },
      (task) => setTimeout(task, 300),
    );
    for (const glob of MARKER_GLOBS) {
      const watcher = vscode.workspace.createFileSystemWatcher(glob, false, false, true);
      this.disposables.push(watcher, watcher.onDidCreate(recheck), watcher.onDidChange(recheck));
    }
    this.disposables.push(vscode.workspace.onDidChangeWorkspaceFolders(recheck));
  }

  isEnabled(): boolean {
    return this.enabled;
  }

  /** Enables Testo, once, if the workspace is a Testo project now. */
  private async check(): Promise<boolean> {
    if (!this.enabled && (await isTestoProject(await findMarkers(), readText))) {
      this.enabled = true;
      void vscode.commands.executeCommand('setContext', ENABLED_KEY, true);
      this.dispose();
      this.enable();
    }
    return this.enabled;
  }

  dispose(): void {
    for (const disposable of this.disposables.splice(0)) {
      disposable.dispose();
    }
  }
}

async function findMarkers(): Promise<TestoMarkers> {
  const paths = (uris: readonly vscode.Uri[]): string[] => uris.map((uri) => uri.fsPath);
  const [configs, installed, composerFiles] = await Promise.all([
    vscode.workspace.findFiles('**/testo.php', DEPENDENCIES, 1),
    // `vendor` is usually git-ignored and in `files.exclude`: search it without excludes.
    vscode.workspace.findFiles('**/vendor/testo/testo/composer.json', null, 1),
    vscode.workspace.findFiles('**/composer.{json,lock}', DEPENDENCIES, MAX_COMPOSER_FILES),
  ]);
  return { configs: paths(configs), installed: paths(installed), composerFiles: paths(composerFiles) };
}

async function readText(path: string): Promise<string> {
  return new TextDecoder().decode(await vscode.workspace.fs.readFile(vscode.Uri.file(path)));
}
