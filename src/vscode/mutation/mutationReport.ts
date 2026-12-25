import { readFile } from 'node:fs/promises';
import * as path from 'node:path';
import * as vscode from 'vscode';
import { cleanMutationReport, mutationReportTabHtml } from '../../testo/infection/htmlReport';
import { readReportSettings } from '../reports';

/** The webview type of the report tab, which `activeWebviewPanelId` names in the menus. */
export const MUTATION_REPORT_VIEW = 'testo.mutationReport';
const TITLE = 'Mutation Report';

/**
 * Opens Infection's HTML report (spec S9, criterion 25): its Back link blanked, in a webview tab or the browser as
 * `testo.reports.openIn` says; «Copy Path» in the tab's title copies the file's path.
 */
export class MutationReportTabs {
  /** The open tabs by report path. */
  private readonly tabs = new Map<string, vscode.WebviewPanel>();
  private loads = 0;

  register(): vscode.Disposable[] {
    return [
      vscode.commands.registerCommand('testo.copyMutationReportPath', () => this.copyPath()),
      new vscode.Disposable(() => {
        for (const tab of this.tabs.values()) {
          tab.dispose();
        }
      }),
    ];
  }

  async open(report: string): Promise<void> {
    cleanMutationReport(report);
    if (readReportSettings(undefined).openIn === 'browser') {
      await vscode.env.openExternal(vscode.Uri.file(report));
      return;
    }
    let page: string;
    try {
      page = await readFile(report, 'utf8');
    } catch (error) {
      void vscode.window.showErrorMessage(`Cannot read the mutation report ${report}: ${error instanceof Error ? error.message : String(error)}`);
      return;
    }
    const folder = vscode.Uri.file(path.dirname(report));
    const options = { enableScripts: true, localResourceRoots: [folder] };
    let tab = this.tabs.get(report);
    if (tab === undefined) {
      tab = vscode.window.createWebviewPanel(MUTATION_REPORT_VIEW, TITLE, vscode.ViewColumn.Active, { ...options, retainContextWhenHidden: true });
      const created = tab;
      created.onDidDispose(() => this.tabs.delete(report));
      this.tabs.set(report, created);
    } else {
      tab.webview.options = options;
      tab.reveal();
    }
    const base = `${tab.webview.asWebviewUri(folder).toString()}/`;
    // A changed document loads again, also when the file is the same as last time.
    tab.webview.html = `${mutationReportTabHtml(page, base, tab.webview.cspSource)}<!-- load ${String(++this.loads)} -->`;
  }

  /** The path of the report the active tab shows. */
  activePath(): string | undefined {
    return [...this.tabs].find(([, tab]) => tab.active)?.[0];
  }

  private async copyPath(): Promise<void> {
    const report = this.activePath();
    if (report !== undefined) {
      await vscode.env.clipboard.writeText(report);
    }
  }
}
