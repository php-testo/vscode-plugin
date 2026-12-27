import * as vscode from 'vscode';
import type { Mutant } from '../../testo/infection/model';
import { diffMode, isPageMessage, mutantDiffState, selectedMutant, viewChanges, type DiffMode, type MutantDiffContent, type MutantDiffHostMessage, type MutantDiffState } from '../../testo/infection/mutantDiffPage';
import { newNonce, panelHtml } from '../../panel/html';
import type { MutationEdits } from './mutationEdits';
import type { MutationsView } from './mutationsView';

export const MUTANT_DIFF_VIEW_ID = 'testo.mutantDiff';

const MODE_KEY = 'testo.mutantDiff.mode';

/** The «Mutant Diff» view (spec S18, criteria 1–6): the diff of the mutant selected in «Mutations». */
export class MutantDiffView implements vscode.WebviewViewProvider, vscode.Disposable {
  private view: vscode.WebviewView | undefined;
  private mode: DiffMode;
  /** What the view and its title got last; undefined until the first update. */
  private last: MutantDiffState | undefined;
  private readonly disposables: vscode.Disposable[] = [];

  constructor(
    private readonly extensionUri: vscode.Uri,
    /** Keeps the mode across restarts (criterion 4). */
    private readonly state: vscode.Memento,
    private readonly mutations: MutationsView,
    private readonly edits: Pick<MutationEdits, 'edit'>,
    /** Opens the editor diff of a mutant, as Show Diff does (criterion 6). */
    private readonly openInEditor: (mutant: Mutant) => Promise<void>,
  ) {
    this.mode = diffMode(state.get<unknown>(MODE_KEY));
  }

  register(): vscode.Disposable[] {
    this.disposables.push(
      vscode.window.registerWebviewViewProvider(MUTANT_DIFF_VIEW_ID, this),
      // A selection, and a redraw of the tree: the mutant's code arrived, or its file now holds the mutation.
      this.mutations.onDidChangeSelection(() => { this.update(); }),
      this.mutations.onDidChangeTreeData(() => { this.update(); }),
      vscode.commands.registerCommand(`${MUTANT_DIFF_VIEW_ID}.unified`, () => { this.setMode('unified'); }),
      vscode.commands.registerCommand(`${MUTANT_DIFF_VIEW_ID}.sideBySide`, () => { this.setMode('sideBySide'); }),
      vscode.commands.registerCommand(`${MUTANT_DIFF_VIEW_ID}.apply`, () => this.edit('apply')),
      vscode.commands.registerCommand(`${MUTANT_DIFF_VIEW_ID}.revert`, () => this.edit('revert')),
      vscode.commands.registerCommand(`${MUTANT_DIFF_VIEW_ID}.openInEditor`, async () => {
        const mutant = this.shown();
        if (mutant !== undefined) {
          await this.openInEditor(mutant);
        }
      }),
    );
    this.update();
    return this.disposables;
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
      script: uri('dist', 'mutantDiff.js'),
      styles: [uri('media', 'mutantDiff', 'mutantDiff.css')],
      root: 'mutantDiff',
    });
    this.disposables.push(
      webview.onDidReceiveMessage((value: unknown) => {
        if (isPageMessage(value)) {
          void this.post(this.viewState().content);
        }
      }),
      view.onDidDispose(() => {
        if (this.view === view) {
          this.view = undefined;
        }
      }),
    );
  }

  /** What the view shows now, for the extension tests. */
  current(): MutantDiffContent {
    return this.viewState().content;
  }

  /** What the view and its title offer now, for the extension tests. */
  currentState(): MutantDiffState {
    return this.viewState();
  }

  private viewState(): MutantDiffState {
    return mutantDiffState(this.shown(), this.mode, (file) => this.mutations.fileName(file), (mutant) => this.mutations.contextOf(mutant));
  }

  private shown(): Mutant | undefined {
    return selectedMutant(this.mutations.selection, this.mutations.shown?.run.mutants);
  }

  private setMode(mode: DiffMode): void {
    this.mode = mode;
    void this.state.update(MODE_KEY, mode);
    this.update();
  }

  private async edit(direction: 'apply' | 'revert'): Promise<void> {
    const mutant = this.shown();
    if (mutant !== undefined) {
      await this.edits.edit(mutant, direction);
    }
  }

  private update(): void {
    const state = this.viewState();
    const changes = viewChanges(this.last, state);
    this.last = state;
    if (changes.contexts) {
      void vscode.commands.executeCommand('setContext', `${MUTANT_DIFF_VIEW_ID}.mode`, state.mode);
      void vscode.commands.executeCommand('setContext', `${MUTANT_DIFF_VIEW_ID}.shown`, state.shown);
      void vscode.commands.executeCommand('setContext', `${MUTANT_DIFF_VIEW_ID}.context`, state.context);
    }
    if (changes.post) {
      void this.post(state.content);
    }
  }

  private async post(content: MutantDiffContent): Promise<void> {
    const view = this.view;
    if (view !== undefined) {
      const message: MutantDiffHostMessage = { type: 'view', view: content };
      await view.webview.postMessage(message);
    }
  }

  dispose(): void {
    for (const each of this.disposables) {
      each.dispose();
    }
    this.view = undefined;
  }
}
