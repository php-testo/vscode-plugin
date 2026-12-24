import { existsSync } from 'node:fs';
import * as vscode from 'vscode';
import { hostFileOf } from '../testo/pathMapping';
import { itemsToOpen } from '../testo/resultPlacement';
import { locationOf } from '../testo/runReader';
import { folderMappers, storeMinLogLevel } from '../vscode/settings';
import type { TestTree } from '../vscode/testTree';
import type { LogLevel } from './model/logLevel';
import { newNonce, panelHtml } from './html';
import { PanelSession, type PanelSink } from './panelSession';
import { parseWebviewMessage, type HostMessage, type ReportAction } from './protocol';

export const PANEL_VIEW_ID = 'testo.panel';

/** The Testo panel: a webview view in the bottom panel that shows the latest run (spec S4). */
export class PanelView implements vscode.WebviewViewProvider, PanelSink {
  readonly session = new PanelSession(this);
  private view: vscode.WebviewView | undefined;

  constructor(
    private readonly extensionUri: vscode.Uri,
    private readonly tree: TestTree,
    /** A press of a report button, or an entry of its menu (S5 criteria 18, 19). */
    readonly report: (path: string, action: ReportAction) => void,
  ) {}

  get resolved(): boolean {
    return this.view !== undefined;
  }

  resolveWebviewView(view: vscode.WebviewView): void {
    this.view = view;
    const webview = view.webview;
    webview.options = {
      enableScripts: true,
      localResourceRoots: [vscode.Uri.joinPath(this.extensionUri, 'dist'), vscode.Uri.joinPath(this.extensionUri, 'media')],
    };
    const uri = (...segments: string[]): string => webview.asWebviewUri(vscode.Uri.joinPath(this.extensionUri, ...segments)).toString();
    webview.html = panelHtml({
      cspSource: webview.cspSource,
      nonce: newNonce(),
      script: uri('dist', 'panel.js'),
      styles: [uri('dist', 'codicon.css'), uri('media', 'panel', 'panel.css')],
    });
    webview.onDidReceiveMessage((value: unknown) => {
      this.receive(value);
    });
    view.onDidDispose(() => {
      this.view = undefined;
    });
  }

  /** A message the webview posted: checked, then handed to the session. */
  receive(value: unknown): void {
    const message = parseWebviewMessage(value);
    if (message !== undefined) {
      this.session.receive(message);
    }
  }

  post(message: HostMessage): void {
    void this.view?.webview.postMessage(message);
  }

  storeLevel(level: LogLevel): void {
    void storeMinLogLevel(level);
  }

  reveal(): void {
    this.view?.show(true);
  }

  /** Opens the discovered test the hint names, or the hint's file at the top when none matches (criterion 20). */
  open(locationHint: string, testType: string | undefined): void {
    const location = locationOf(locationHint, hostFile);
    if (location === undefined) {
      return;
    }
    const item = itemsToOpen(location, testType)
      .map((id) => this.tree.itemById(id))
      .find((found) => found !== undefined);
    const uri = item?.uri ?? vscode.Uri.file(location.path);
    const range = item?.uri === undefined ? undefined : item.range;
    void vscode.window.showTextDocument(uri, range === undefined ? {} : { selection: new vscode.Range(range.start, range.start) });
  }

  openFile(path: string, line: number): void {
    const uri = vscode.Uri.file(hostFile(path));
    const at = new vscode.Position(line - 1, 0);
    void Promise.resolve(vscode.workspace.fs.stat(uri)).then(
      () => vscode.window.showTextDocument(uri, { selection: new vscode.Range(at, at) }),
      () => undefined,
    );
  }
}

/** A file Testo named, on the host: the panel shows a run's paths as Testo printed them (spec S10, criterion 15). */
function hostFile(file: string): string {
  return hostFileOf(file, folderMappers(), existsSync);
}
