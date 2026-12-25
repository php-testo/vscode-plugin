import * as vscode from 'vscode';
import { coalesce } from '../coalesce';
import { runWithProfile } from './profileRuns';
import type { TestRunner } from './testRunner';
import type { TestTree } from './testTree';

/**
 * Runs or debugs [request] started outside the Test Explorer's own buttons. It has no stop of its own: Stop in Test
 * Results stops it through the run's token, which the runner follows.
 */
export async function startRequest(runner: TestRunner, request: vscode.TestRunRequest, debug = false): Promise<void> {
  const cancellation = new vscode.CancellationTokenSource();
  try {
    await (debug ? runner.debug(request, cancellation.token) : runner.run(request, cancellation.token));
  } finally {
    cancellation.dispose();
  }
}

/** The context key the editor title run menu reads: the paths of the files with Testo tests, as `resourcePath` gives them. */
const TEST_FILES_KEY = 'testo.testFiles';

/** How an editor title entry runs the tests of its file. */
type FileRunKind = 'run' | 'debug' | 'coverage';

/** «Run Testo Tests in File», «Debug …» and «… with Coverage» in the editor title run menu of Testo test files. */
export class EditorRun implements vscode.Disposable {
  private readonly disposables: vscode.Disposable[] = [];
  private shown: string | undefined;
  private disposed = false;
  /** One sync for all the file changes of a discovery pass, which changes the files one by one. */
  private readonly requestSync = coalesce(
    () => {
      this.sync();
    },
    (task) => setTimeout(task, 0),
  );

  constructor(
    private readonly tree: TestTree,
    private readonly runner: TestRunner,
    private readonly coverageProfile: vscode.TestRunProfile,
  ) {
    this.disposables.push(
      tree.onDidChangeFiles(() => {
        this.requestSync();
      }),
      vscode.commands.registerCommand('testo.runFile', (uri?: vscode.Uri) => this.start(uri, 'run')),
      vscode.commands.registerCommand('testo.debugFile', (uri?: vscode.Uri) => this.start(uri, 'debug')),
      vscode.commands.registerCommand('testo.coverageFile', (uri?: vscode.Uri) => this.start(uri, 'coverage')),
    );
    this.sync();
  }

  /** The files the menu entries show for: every file item of the tree, each a file with tests. */
  testFiles(): string[] {
    return this.tree.roots().flatMap((item) => (item.uri === undefined ? [] : [item.uri.fsPath]));
  }

  private sync(): void {
    if (this.disposed) {
      return;
    }
    const files = this.testFiles();
    const key = files.join('\n');
    if (key !== this.shown) {
      this.shown = key;
      void vscode.commands.executeCommand('setContext', TEST_FILES_KEY, files);
    }
  }

  /** Runs the tests of the file the menu belongs to, or of the active editor's file, as [kind] says. */
  private async start(uri: vscode.Uri | undefined, kind: FileRunKind): Promise<void> {
    const file = uri ?? vscode.window.activeTextEditor?.document.uri;
    const items = file === undefined ? [] : this.tree.itemsUnder(file);
    if (items.length === 0) {
      void vscode.window.showInformationMessage('No Testo tests found in this file.');
      return;
    }
    await (kind === 'coverage'
      ? runWithProfile(this.coverageProfile, items)
      : startRequest(this.runner, new vscode.TestRunRequest(items), kind === 'debug'));
  }

  dispose(): void {
    this.disposed = true;
    for (const disposable of this.disposables) {
      disposable.dispose();
    }
  }
}
