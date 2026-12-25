import * as vscode from 'vscode';
import { coalesce } from '../../coalesce';
import type { CatalogEntry } from '../../testo/infection/catalog';
import { pickerOrder, pickerText, runRowDescription, runRowIcon, type RunRowIcon } from '../../testo/infection/viewText';

export const MUTATION_RUNS_VIEW_ID = 'testo.mutationRuns';
/** The command a row's click runs: shows the row's run in «Mutations» (criterion 4). */
export const SHOW_MUTATION_RUN_COMMAND = 'testo.mutationRuns.show';

const ICONS: Readonly<Record<RunRowIcon, vscode.ThemeIcon>> = {
  passed: new vscode.ThemeIcon('pass', new vscode.ThemeColor('testing.iconPassed')),
  failed: new vscode.ThemeIcon('error', new vscode.ThemeColor('testing.iconFailed')),
  cancelled: new vscode.ThemeIcon('circle-slash', new vscode.ThemeColor('disabledForeground')),
  running: new vscode.ThemeIcon('loading~spin'),
  pinned: new vscode.ThemeIcon('pinned'),
};

/** What the view reads of mutation testing. */
export interface MutationRunsSource {
  /** The kept and running mutation runs of the history. */
  entries(): CatalogEntry[];
  pinned(): ReadonlySet<string>;
  /** The folder of the run «Mutations» shows. */
  shownDir(): string | undefined;
  /** Shows the run in [dir] in «Mutations»; false when it cannot be read. */
  show(dir: string): boolean;
}

/** A row as the view draws it: what the extension tests read. */
export interface MutationRunRow {
  readonly dir: string;
  readonly label: string;
  readonly description: string;
  readonly icon: RunRowIcon;
}

/** The «Mutation Runs» view (spec S15, criteria 1–5, 7, 8): a thin adapter over `catalog.ts` and `viewText.ts`. */
export class MutationRunsView implements vscode.TreeDataProvider<MutationRunRow>, vscode.Disposable {
  private readonly changed = new vscode.EventEmitter<undefined>();
  readonly onDidChangeTreeData = this.changed.event;
  /** Rows whose folder could not be read: dropped until the extension restarts (criterion 5). */
  private readonly dropped = new Set<string>();
  /** One redraw for the bursts of events a run gives. */
  readonly refresh = coalesce(
    () => {
      this.changed.fire(undefined);
    },
    (task) => setTimeout(task, 50),
  );

  constructor(
    private readonly source: MutationRunsSource,
    private readonly formatTime: (ms: number) => string = (ms) => new Date(ms).toLocaleString(),
  ) {}

  register(): vscode.Disposable[] {
    return [
      vscode.window.registerTreeDataProvider(MUTATION_RUNS_VIEW_ID, this),
      vscode.commands.registerCommand(SHOW_MUTATION_RUN_COMMAND, (dir: unknown) => {
        if (typeof dir === 'string') {
          this.show(dir);
        }
      }),
    ];
  }

  rows(): MutationRunRow[] {
    const pinned = this.source.pinned();
    const shown = this.source.shownDir();
    const entries = this.source.entries().filter((entry) => !this.dropped.has(entry.dir));
    return pickerOrder(entries, pinned).map((entry) => ({
      dir: entry.dir,
      label: pickerText(entry.picker),
      description: runRowDescription(this.formatTime(entry.startedAt), entry.dir === shown),
      icon: runRowIcon(entry, pinned),
    }));
  }

  getChildren(row?: MutationRunRow): MutationRunRow[] {
    return row === undefined ? this.rows() : [];
  }

  getTreeItem(row: MutationRunRow): vscode.TreeItem {
    const item = new vscode.TreeItem(row.label, vscode.TreeItemCollapsibleState.None);
    item.id = row.dir;
    item.description = row.description;
    item.iconPath = ICONS[row.icon];
    item.command = { command: SHOW_MUTATION_RUN_COMMAND, title: 'Show', arguments: [row.dir] };
    return item;
  }

  /** Shows the run in [dir] (criterion 4); a folder that cannot be read loses its row (criterion 5). */
  show(dir: string): void {
    if (this.source.show(dir)) {
      return;
    }
    void vscode.window.showErrorMessage(`Cannot read the mutation run in ${dir}.`);
    this.dropped.add(dir);
    this.changed.fire(undefined);
  }

  dispose(): void {
    this.changed.dispose();
  }
}
