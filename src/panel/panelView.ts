import { existsSync } from 'node:fs';
import * as vscode from 'vscode';
import { hostFileOf } from '../testo/pathMapping';
import { itemsToOpen } from '../testo/resultPlacement';
import { locationOf } from '../testo/runReader';
import { folderMappers, storeMinLogLevel, type ProfileValues } from '../vscode/settings';
import type { TestTree } from '../vscode/testTree';
import type { LogLevel } from './model/logLevel';
import { newNonce, panelHtml } from './html';
import { PanelSession, type PanelHost, type PanelSink } from './panelSession';
import { parseWebviewMessage, type HostMessage, type ReportAction, type ToolbarCommand } from './protocol';

export const PANEL_VIEW_ID = 'testo.panel';

/** The Testo panel: a webview view in the bottom panel that shows the latest run (spec S4). */
export class PanelView implements vscode.WebviewViewProvider, PanelHost, PanelSink {
  readonly session: PanelSession;
  private view: vscode.WebviewView | undefined;
  /** The title of a replay, «<label> (replay)»; undefined for a live run (S7 criterion 13). */
  private replayTitle: string | undefined;
  private viewTitle: string | undefined;

  constructor(
    private readonly extensionUri: vscode.Uri,
    private readonly tree: TestTree,
    /** A press of a report button, or an entry of its menu (S5 criteria 18, 19). */
    readonly report: (path: string, action: ReportAction) => void,
    /** The clock of the run model; a replay sets it to each event's recorded time (S7 criterion 13). */
    now: () => number = Date.now,
    /** The named profile's run-time keys of the run shown, whose `pathMappings` may differ (spec S11, criterion 7). */
    private readonly profileValues: () => ProfileValues | undefined = () => undefined,
  ) {
    // Until the sidebar's Tests view exists, this one view shows the whole run: it takes the posts as the Tests view
    // and is revealed as the output view (spec S12, slice S12.1).
    const isResolved = (): boolean => this.resolved;
    const output: PanelSink = {
      get resolved() {
        return isResolved();
      },
      post: () => undefined,
      reveal: () => {
        this.reveal();
      },
      describe: () => undefined,
    };
    this.session = new PanelSession(this, { tests: this, output }, undefined, now);
  }

  /** Titles the panel «[label] (replay)», or gives it back its own title for a live run when [label] is undefined. */
  setReplayTitle(label: string | undefined): void {
    this.replayTitle = label === undefined ? undefined : `${label} (replay)`;
    this.showTitle();
    this.session.setReplay(label !== undefined);
  }

  private showTitle(): void {
    const title = this.replayTitle ?? this.viewTitle;
    if (this.view !== undefined && title !== undefined) {
      this.view.title = title;
    }
  }

  get resolved(): boolean {
    return this.view !== undefined;
  }

  resolveWebviewView(view: vscode.WebviewView): void {
    this.view = view;
    this.viewTitle = view.title;
    this.showTitle();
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

  command(command: ToolbarCommand): void {
    void vscode.commands.executeCommand(command);
  }

  describe(text: string): void {
    if (this.view !== undefined) {
      this.view.description = text;
    }
  }

  /** Opens the discovered test the hint names, or the hint's file at the top when none matches (criterion 20). */
  open(locationHint: string, testType: string | undefined): void {
    const location = locationOf(locationHint, (file) => this.hostFile(file));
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

  /** A file Testo named, on the host: the panel shows a run's paths as Testo printed them (spec S10, criterion 15). */
  private hostFile(file: string): string {
    return hostFileOf(file, folderMappers(this.profileValues()), existsSync);
  }

  openFile(path: string, line: number): void {
    const uri = vscode.Uri.file(this.hostFile(path));
    const at = new vscode.Position(line - 1, 0);
    void Promise.resolve(vscode.workspace.fs.stat(uri)).then(
      () => vscode.window.showTextDocument(uri, { selection: new vscode.Range(at, at) }),
      () => undefined,
    );
  }
}
