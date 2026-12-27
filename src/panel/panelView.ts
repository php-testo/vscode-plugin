import { existsSync } from 'node:fs';
import * as vscode from 'vscode';
import { hostFileOf } from '../testo/pathMapping';
import { itemsToOpen } from '../testo/resultPlacement';
import { locationOf } from '../testo/runReader';
import { folderMappers, storeMinLogLevel, type ProfileValues } from '../vscode/settings';
import type { TestTree } from '../vscode/testTree';
import type { LogLevel } from './model/logLevel';
import { nodeItem } from './model/nodeTarget';
import type { PanelNode } from './model/runModel';
import { newNonce, panelHtml, type PanelPage } from './html';
import { PanelSession, type PanelHost, type PanelSink, type PanelViews } from './panelSession';
import { parseWebviewMessage, type HostMessage, type ReportAction, type ToolbarCommand } from './protocol';

/** The bottom output view (spec S12, criteria 17, 18). */
export const PANEL_VIEW_ID = 'testo.panel';
/** The sidebar's Tests view: toolbar, summary row and tree (spec S12, criteria 2–4, 9, 10). */
export const RESULTS_VIEW_ID = 'testo.results';

/** One webview view of the run: it loads the panel page in its mode and hands what the page posts to [receive]. */
export class RunView implements vscode.WebviewViewProvider, PanelSink {
  private view: vscode.WebviewView | undefined;
  /** The latest description, kept while the view is not resolved: the session sends one only when it changes. */
  private description = '';

  constructor(
    private readonly extensionUri: vscode.Uri,
    private readonly id: string,
    private readonly mode: NonNullable<PanelPage['mode']>,
    private readonly receive: (value: unknown) => void,
  ) {}

  get resolved(): boolean {
    return this.view !== undefined;
  }

  /** Whether the view is resolved and shown on the screen now. */
  get visible(): boolean {
    return this.view?.visible ?? false;
  }

  resolveWebviewView(view: vscode.WebviewView): void {
    this.view = view;
    this.showDescription();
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
      mode: this.mode,
    });
    webview.onDidReceiveMessage((value: unknown) => {
      this.receive(value);
    });
    view.onDidDispose(() => {
      this.view = undefined;
    });
  }

  post(message: HostMessage): void {
    void this.view?.webview.postMessage(message);
  }

  /** Shows the view and leaves the focus where it is; a view never opened is opened through its focus command. */
  reveal(): void {
    if (this.view === undefined) {
      void vscode.commands.executeCommand(`${this.id}.focus`, { preserveFocus: true });
    } else {
      this.view.show(true);
    }
  }

  describe(text: string): void {
    this.description = text;
    this.showDescription();
  }

  private showDescription(): void {
    if (this.view !== undefined) {
      this.view.description = this.description;
    }
  }
}

/**
 * The run's two webview views, the sidebar's Tests view and the bottom output view, over one session (spec S12), and
 * what the session asks of VS Code.
 */
export class PanelView implements PanelHost {
  readonly session: PanelSession;
  readonly tests: RunView;
  readonly output: RunView;

  constructor(
    extensionUri: vscode.Uri,
    private readonly tree: TestTree,
    /** A press of a report button, or an entry of its menu (S5 criteria 18, 19). */
    readonly report: (path: string, action: ReportAction) => void,
    /** The clock of the run model; a replay sets it to each event's recorded time (S7 criterion 13). */
    now: () => number = Date.now,
    /** The named profile's run-time keys of the run shown, whose `pathMappings` may differ (spec S11, criterion 7). */
    private readonly profileValues: () => ProfileValues | undefined = () => undefined,
  ) {
    this.tests = new RunView(extensionUri, RESULTS_VIEW_ID, 'tests', (value) => {
      this.receive(value, 'tests');
    });
    this.output = new RunView(extensionUri, PANEL_VIEW_ID, 'output', (value) => {
      this.receive(value, 'output');
    });
    this.session = new PanelSession(this, { tests: this.tests, output: this.output }, undefined, now);
  }

  /** Describes the Tests view as «[label] (replay)», or clears it for a live run when [label] is undefined (criterion 9). */
  setReplayTitle(label: string | undefined): void {
    this.tests.describe(label === undefined ? '' : `${label} (replay)`);
    this.session.setReplay(label !== undefined);
  }

  /** A message a view's page posted, checked, then handed to the session; [from] is unset when an extension test sends it. */
  receive(value: unknown, from?: keyof PanelViews): void {
    const message = parseWebviewMessage(value);
    if (message !== undefined) {
      this.session.receive(message, from);
    }
  }

  storeLevel(level: LogLevel): void {
    void storeMinLogLevel(level);
  }

  command(command: ToolbarCommand): void {
    void vscode.commands.executeCommand(command);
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

  itemOf(node: PanelNode): string | undefined {
    return nodeItem(node, (file) => this.hostFile(file), (id) => this.tree.itemById(id) !== undefined);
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
