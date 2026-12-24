import * as vscode from 'vscode';
import { coalesce } from '../coalesce';
import type { TestRunner } from './testRunner';
import type { TestTree } from './testTree';

/** The context key the editor title run menu reads: the paths of the files with Testo tests, as `resourcePath` gives them. */
const TEST_FILES_KEY = 'testo.testFiles';

/** «Run Testo Tests in File» and «Debug Testo Tests in File» in the editor title run menu of Testo test files. */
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
  ) {
    this.disposables.push(
      tree.onDidChangeFiles(() => {
        this.requestSync();
      }),
      vscode.commands.registerCommand('testo.runFile', (uri?: vscode.Uri) => this.start(uri, false)),
      vscode.commands.registerCommand('testo.debugFile', (uri?: vscode.Uri) => this.start(uri, true)),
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

  /** Runs or debugs the tests of the file the menu belongs to, or of the active editor's file. */
  private async start(uri: vscode.Uri | undefined, debug: boolean): Promise<void> {
    const file = uri ?? vscode.window.activeTextEditor?.document.uri;
    const items = file === undefined ? [] : this.tree.itemsUnder(file);
    if (items.length === 0) {
      void vscode.window.showInformationMessage('No Testo tests found in this file.');
      return;
    }
    const request = new vscode.TestRunRequest(items);
    const cancellation = new vscode.CancellationTokenSource();
    try {
      await (debug ? this.runner.debug(request, cancellation.token) : this.runner.run(request, cancellation.token));
    } finally {
      cancellation.dispose();
    }
  }

  dispose(): void {
    this.disposed = true;
    for (const disposable of this.disposables) {
      disposable.dispose();
    }
  }
}
