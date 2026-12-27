import * as vscode from 'vscode';
import type { ArchivedMutationRun } from '../../testo/infection/archive';
import { changedFiles } from '../../testo/infection/changed';
import { fileMarks, MARK_STATUSES, markedLineNumbers, markedRun, parseHiddenStatuses, type FileMarks, type MarkStatus } from '../../testo/infection/editorMarks';
import type { Mutant, MutantStatus } from '../../testo/infection/model';
import { readRunFile, runFilePath } from '../../testo/infection/runFiles';
import { shownFromArchive, statusIcon, type ShownMutationRun } from '../../testo/infection/shownRun';
import { STATUS_LABELS } from '../../testo/infection/view';
import { normalizePath } from '../../testo/locationHint';
import type { MutationsView } from './mutationsView';

const ENABLED_KEY = 'testo.mutations.editorMarks';
const HIDDEN_KEY = 'testo.mutations.editorMarks.hidden';
const REFRESH_MS = 300;
/** `KI:TestoMutationEditorMarks.kt:291`. */
const ESCAPED_LIGHT = '#E05555';
const ESCAPED_DARK = '#C75450';

/** The marks of one file, with the run they come from. */
export interface MarkedFile {
  readonly run: ShownMutationRun;
  readonly marks: FileMarks;
}

/**
 * The mutants in the editor (spec S9, criterion 23): a gutter icon per line, the worst status first, and a wavy
 * underline over escaped code, for the run the view shows, else the latest. A file changed since the run gets none.
 */
export class MutationMarks implements vscode.Disposable {
  private readonly gutters = new Map<MarkStatus, vscode.TextEditorDecorationType>();
  private readonly underline: vscode.TextEditorDecorationType;
  private readonly subscriptions: vscode.Disposable[] = [];
  private timer: NodeJS.Timeout | undefined;
  /** The archived run marked while the view shows none, by its folder. */
  private latest: ShownMutationRun | undefined;
  private marked = new Map<string, MarkedFile>();
  /** The newest kept run while the view shows none, read once until the history changes; null when there is none. */
  private newest: string | null | undefined;
  /** The normalised host paths of the marked run's files: an edit of one may move its code off Infection's offsets. */
  private watched = new Set<string>();
  /** The line numbers last set as `testo.mutations.markedLines`. */
  private lastMarkedLines: readonly number[] | undefined;

  constructor(
    private readonly view: MutationsView,
    /** Kept across sessions, as IDEA keeps them per application. */
    private readonly state: vscode.Memento,
    iconRoot: vscode.Uri,
    /** The kept mutation runs of the history. */
    private readonly catalog: () => readonly { readonly dir: string; readonly startedAt: number }[],
    private readonly load: (dir: string) => ArchivedMutationRun | undefined,
    private readonly roots: () => readonly string[],
  ) {
    for (const status of ['running', ...MARK_STATUSES] as const) {
      const name = statusIcon(status === 'running' ? 'unfinished' : status);
      this.gutters.set(status, vscode.window.createTextEditorDecorationType({
        light: { gutterIconPath: vscode.Uri.joinPath(iconRoot, `${name}.svg`) },
        dark: { gutterIconPath: vscode.Uri.joinPath(iconRoot, `${name}_dark.svg`) },
        gutterIconSize: 'contain',
      }));
    }
    this.underline = vscode.window.createTextEditorDecorationType({
      light: { textDecoration: `underline wavy ${ESCAPED_LIGHT}`, overviewRulerColor: ESCAPED_LIGHT },
      dark: { textDecoration: `underline wavy ${ESCAPED_DARK}`, overviewRulerColor: ESCAPED_DARK },
      overviewRulerLane: vscode.OverviewRulerLane.Right,
    });
  }

  register(): { dispose(): void }[] {
    const later = (): void => { this.refresh(); };
    const ofRun = (uri: vscode.Uri): void => { if (uri.scheme === 'file' && this.watched.has(normalizePath(uri.fsPath))) later(); };
    // Edits made outside the editor too, such as a git checkout.
    const watcher = vscode.workspace.createFileSystemWatcher('**/*.php');
    this.subscriptions.push(
      this.view.onDidChangeTreeData(later),
      vscode.window.onDidChangeVisibleTextEditors(later),
      vscode.window.onDidChangeActiveTextEditor(() => { this.updateMarkedLines(); }),
      vscode.workspace.onDidChangeTextDocument((event) => { ofRun(event.document.uri); }),
      vscode.workspace.onDidSaveTextDocument((document) => { ofRun(document.uri); }),
      watcher,
      watcher.onDidChange(ofRun),
      watcher.onDidCreate(ofRun),
      watcher.onDidDelete(ofRun),
      vscode.commands.registerCommand('testo.mutations.showMarks', () => this.setEnabled(true)),
      vscode.commands.registerCommand('testo.mutations.hideMarks', () => this.setEnabled(false)),
      vscode.commands.registerCommand('testo.mutations.markStatuses', () => this.pickStatuses()),
    );
    this.updateContext();
    this.refresh();
    return [this, ...this.subscriptions];
  }

  get enabled(): boolean {
    return this.state.get<unknown>(ENABLED_KEY) !== false;
  }

  get hidden(): Set<MutantStatus> {
    return parseHiddenStatuses(this.state.get<unknown>(HIDDEN_KEY));
  }

  async setEnabled(on: boolean): Promise<void> {
    await this.state.update(ENABLED_KEY, on);
    this.updateContext();
    this.compute();
  }

  async setHidden(hidden: Iterable<MutantStatus>): Promise<void> {
    await this.state.update(HIDDEN_KEY, MARK_STATUSES.filter((status) => new Set(hidden).has(status)));
    this.compute();
  }

  /** The numbers of the active editor's marked lines, as the line-number menu reads them (spec S18, criterion 10). */
  get markedLines(): readonly number[] {
    return this.lastMarkedLines ?? [];
  }

  /** The marks of the file at [fsPath] as last drawn. */
  marksOf(fsPath: string): MarkedFile | undefined {
    return this.marked.get(normalizePath(fsPath));
  }

  /** The mutants marked on [line] of the file at [fsPath], worst first. */
  mutantsAt(fsPath: string, line: number): { readonly run: ShownMutationRun; readonly mutants: readonly Mutant[] } | undefined {
    const file = this.marksOf(fsPath);
    const mutants = file?.marks.lines.find((each) => each.line === line)?.mutants;
    return file === undefined || mutants === undefined ? undefined : { run: file.run, mutants };
  }

  /** A mutation run was kept or a Testo run deleted: the newest kept run is read again. */
  historyChanged(): void {
    this.newest = undefined;
    this.latest = undefined;
    this.refresh();
  }

  /** Throttled, not debounced: Infection reports mutants faster than the delay (`KI:TestoMutationEditorMarks.kt:103-106`). */
  refresh(): void {
    this.timer ??= setTimeout(() => {
      this.timer = undefined;
      this.compute();
    }, REFRESH_MS);
  }

  /** Works the marks out now and draws them in the visible editors. */
  compute(): void {
    const run = this.markedRun();
    if (run === undefined) {
      this.watched = new Set();
    }
    this.marked = run === undefined ? new Map<string, MarkedFile>() : this.marksOfRun(run);
    for (const editor of vscode.window.visibleTextEditors) {
      const file = editor.document.uri.scheme === 'file' ? this.marked.get(normalizePath(editor.document.uri.fsPath)) : undefined;
      for (const [status, type] of this.gutters) {
        const lines = file?.marks.lines.filter((each) => each.worst === status) ?? [];
        editor.setDecorations(type, lines.map((each) => new vscode.Range(each.line, 0, each.line, 0)));
      }
      editor.setDecorations(this.underline, (file?.marks.underlines ?? []).map((each) => ({
        range: new vscode.Range(each.start.line, each.start.character, each.end.line, each.end.character),
        hoverMessage: `Escaped mutant: ${each.mutant.mutator}`,
      })));
    }
    this.updateMarkedLines();
  }

  dispose(): void {
    clearTimeout(this.timer);
    for (const type of [...this.gutters.values(), this.underline]) {
      type.dispose();
    }
  }

  private markedRun(): ShownMutationRun | undefined {
    const shown = this.view.shown;
    const catalog = (): readonly { readonly dir: string; readonly startedAt: number }[] => {
      this.newest ??= markedRun(true, undefined, this.catalog()) ?? null;
      return this.newest === null ? [] : [{ dir: this.newest, startedAt: 0 }];
    };
    const dir = markedRun(this.enabled, shown?.dir, shown === undefined && this.enabled ? catalog() : []);
    if (dir === undefined || dir === shown?.dir) {
      return dir === undefined ? undefined : shown;
    }
    if (this.latest?.dir !== dir) {
      const archived = this.load(dir);
      this.latest = archived === undefined ? undefined : shownFromArchive(archived);
    }
    return this.latest;
  }

  /** Each file of [run] still saved as Infection read it, by its normalised host path. */
  private marksOfRun(run: ShownMutationRun): Map<string, MarkedFile> {
    const hidden = this.hidden;
    const localOf = (file: string): string | undefined => runFilePath(run.localPaths.get(file) ?? file, this.roots());
    const unsaved = new Set(vscode.workspace.textDocuments.filter((document) => document.isDirty).map((document) => document.uri.fsPath));
    const files = run.run.files.map((file) => file.path);
    const changed = changedFiles({ localPaths: new Map(files.map((file) => [file, localOf(file)])), fingerprints: run.fingerprints, unsaved });
    this.watched = new Set(files.flatMap((file) => { const local = localOf(file); return local === undefined ? [] : [normalizePath(local)]; }));
    const marked = new Map<string, MarkedFile>();
    for (const file of run.run.files) {
      const local = localOf(file.path);
      const content = local === undefined || changed.has(file.path) ? undefined : readRunFile(local);
      if (local !== undefined && content !== undefined) {
        marked.set(normalizePath(local), { run, marks: fileMarks(file.mutants, content, hidden) });
      }
    }
    return marked;
  }

  /** The per-status toggles of «Show Mutants in Editor» (`KI:TestoMutationActions.kt:439-455`). */
  private async pickStatuses(): Promise<void> {
    const hidden = this.hidden;
    const picked = await vscode.window.showQuickPick(
      MARK_STATUSES.map((status) => ({ label: STATUS_LABELS[status], status, picked: !hidden.has(status) })),
      { canPickMany: true, title: 'Mutant Statuses in Editor' },
    );
    if (picked !== undefined) {
      const shown = new Set(picked.map((each) => each.status));
      await this.setHidden(MARK_STATUSES.filter((status) => !shown.has(status)));
    }
  }

  /** The marked line numbers of the active editor, for the line-number menu (spec S18, criterion 10). */
  private updateMarkedLines(): void {
    const uri = vscode.window.activeTextEditor?.document.uri;
    const lines = markedLineNumbers(uri?.scheme === 'file' ? this.marksOf(uri.fsPath)?.marks : undefined);
    if (lines.join() !== this.lastMarkedLines?.join()) {
      this.lastMarkedLines = lines;
      void vscode.commands.executeCommand('setContext', 'testo.mutations.markedLines', lines);
    }
  }

  private updateContext(): void {
    void vscode.commands.executeCommand('setContext', 'testo.mutations.editorMarks', this.enabled);
  }
}
