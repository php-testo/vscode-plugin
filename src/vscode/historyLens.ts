import * as vscode from 'vscode';
import { registerSwitchedLens } from './lensSwitch';
import { historyLenses, keyIn, loadHistoryIndex, NO_RUN_WITH_TEST, RUNS_WITH_TEST, SHOW_HISTORY, type HistoryIndex, type KeyFolder, type LensTest } from '../testo/historyIndex';
import { historyRow } from '../testo/historyRows';
import { normalizePath } from '../testo/locationHint';
import type { ListedRun } from '../testo/runFolders';
import type { TestTree } from './testTree';

const COMMAND = 'testo.history.forTest';

/** What the lens needs of the history: its runs, the run the panel shows, and when either changes. */
export interface LensHistory {
  readonly onDidChangeTreeData: vscode.Event<undefined>;
  listed(): readonly ListedRun[];
  shownId(): string | undefined;
}

interface RunPick extends vscode.QuickPickItem {
  readonly run: ListedRun;
}

const LOAD_REPLAY: vscode.QuickInputButton = { iconPath: new vscode.ThemeIcon('history'), tooltip: 'Load replay' };
const REPEAT_RUN: vscode.QuickInputButton = { iconPath: new vscode.ThemeIcon('debug-rerun'), tooltip: 'Repeat run' };

/** The «Show history» lens above each test an archived run holds (S7 criteria 24–26): a thin adapter. */
export class HistoryLens implements vscode.CodeLensProvider, vscode.Disposable {
  private readonly changed = new vscode.EventEmitter<void>();
  readonly onDidChangeCodeLenses = this.changed.event;
  private index: HistoryIndex | undefined;
  private readonly subscriptions: vscode.Disposable[];

  constructor(
    private readonly history: LensHistory,
    private readonly tree: TestTree,
    /** Selects the test of one of the keys in the panel, after a replay. */
    private readonly revealTest: (keys: readonly string[], folders: readonly KeyFolder[]) => void,
  ) {
    // Criterion 25: a run archived, imported, deleted or given another retention redraws the view and the lenses.
    // A test added, moved or removed in a file moves the lenses too.
    this.subscriptions = [
      history.onDidChangeTreeData(() => {
        this.index = undefined;
        this.changed.fire();
      }),
      tree.onDidChangeFiles(() => {
        this.changed.fire();
      }),
    ];
  }

  register(): vscode.Disposable[] {
    return [
      ...registerSwitchedLens(this, 'codeLens.history'),
      vscode.commands.registerCommand(COMMAND, (keys: unknown) =>
        this.pick(Array.isArray(keys) ? keys.filter((key): key is string => typeof key === 'string') : []),
      ),
    ];
  }

  provideCodeLenses(document: vscode.TextDocument): vscode.CodeLens[] {
    return historyLenses(this.testsIn(normalizePath(document.uri.fsPath)), this.current()).map(
      (lens) => new vscode.CodeLens(new vscode.Range(lens.line, 0, lens.line, 0), { title: SHOW_HISTORY, command: COMMAND, arguments: [lens.keys] }),
    );
  }

  dispose(): void {
    for (const each of this.subscriptions) {
      each.dispose();
    }
    this.changed.dispose();
  }

  private current(): HistoryIndex {
    this.index ??= loadHistoryIndex(this.history.listed());
    return this.index;
  }

  /** The method and function tests declared in [file], never a class or a data set (criterion 24). */
  private testsIn(file: string): LensTest[] {
    const folders = workspaceFolders();
    const tests: LensTest[] = [];
    const visit = (item: vscode.TestItem): void => {
      const location = this.tree.locationOf(item);
      const line = item.range?.start.line;
      if (location !== undefined && line !== undefined && item.uri !== undefined && normalizePath(item.uri.fsPath) === file && this.tree.kindsOf(location) !== undefined) {
        const keys = (this.tree.copiesOf(item) ?? [location]).flatMap((each) => keyIn(folders, each) ?? []);
        tests.push({ line, keys });
      }
      item.children.forEach(visit);
    };
    this.tree.roots().forEach(visit);
    return tests;
  }

  /** Criterion 26. */
  private async pick(keys: readonly string[]): Promise<void> {
    const ids = this.current().runsWith(keys);
    const listed = new Map(this.history.listed().map((run) => [run.id, run]));
    const runs = ids.flatMap((id) => listed.get(id) ?? []);
    if (runs.length === 0) {
      void vscode.window.showInformationMessage(NO_RUN_WITH_TEST);
      return;
    }
    const shown = this.history.shownId();
    const picker = vscode.window.createQuickPick<RunPick>();
    picker.title = RUNS_WITH_TEST;
    picker.items = runs.map((run) => {
      const row = historyRow(run.manifest, { shown: run.id === shown, formatTime: (ms) => new Date(ms).toLocaleString() });
      return { label: row.label, description: row.description, buttons: [LOAD_REPLAY, REPEAT_RUN], run };
    });
    const chosen = await new Promise<{ readonly run: ListedRun; readonly repeat: boolean } | undefined>((resolve) => {
      picker.onDidAccept(() => {
        const [item] = picker.selectedItems;
        resolve(item === undefined ? undefined : { run: item.run, repeat: false });
      });
      picker.onDidTriggerItemButton((event) => {
        resolve({ run: event.item.run, repeat: event.button === REPEAT_RUN });
      });
      picker.onDidHide(() => {
        resolve(undefined);
      });
      picker.show();
    });
    picker.dispose();
    if (chosen === undefined) {
      return;
    }
    if (chosen.repeat) {
      await vscode.commands.executeCommand('testo.history.repeat', chosen.run);
      return;
    }
    // A refused replay (a run in progress, criterion 14) leaves the live run in the panel: select nothing there.
    if ((await vscode.commands.executeCommand<boolean | undefined>('testo.history.replay', chosen.run)) === true) {
      this.revealTest(keys, workspaceFolders());
    }
  }
}

function workspaceFolders(): KeyFolder[] {
  return (vscode.workspace.workspaceFolders ?? []).map((folder) => ({ name: folder.name, path: folder.uri.fsPath }));
}
