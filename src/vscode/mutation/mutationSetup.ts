import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import * as path from 'node:path';
import * as vscode from 'vscode';
import { listPhpModules } from '../../coverage/moduleProbe';
import { LazyRefresh } from '../../lazyRefresh';
import { hostProbe } from '../../testo/containerCommand';
import {
  DRIVER_DOCS,
  FIX_LABELS,
  INFECTION_CONFIG_NAMES,
  INSTALL_COMMANDS,
  infectionConfigText,
  installQuestion,
  newestRunOf,
  setupCheckContext,
  setupChecks,
  setupRows,
  type SetupCheck,
  type SetupFix,
  type SetupRow,
} from '../../testo/infection/setupChecks';
import { PathMapper } from '../../testo/pathMapping';
import type { ListedRun } from '../../testo/runFolders';
import { readCoverageSettings } from '../coverage';
import type { PhpLocator } from '../phpLocator';
import { runWithProfile } from '../profileRuns';
import { runPathsOf } from '../runPaths';
import { readSettings } from '../settings';
import { SETTINGS_VIEW_ID } from '../settingsView';

const WINDOWS_HOST = process.platform === 'win32';

export const CHECK_SETUP_COMMAND = 'testo.mutation.checkSetup';
const INSTALL_TERMINAL = 'Testo: install Infection';
const CONFIG_FILE = INFECTION_CONFIG_NAMES[0];

/** The command of each fix (spec S13, criterion 13). */
const FIX_COMMANDS: Readonly<Record<SetupFix, string>> = {
  openSettings: 'testo.mutation.setup.openSettings',
  howToInstall: 'testo.mutation.setup.howToInstall',
  installInfection: 'testo.mutation.setup.installInfection',
  createConfig: 'testo.mutation.setup.createConfig',
  runAllWithMutation: 'testo.mutation.setup.runAllWithMutation',
};

/** A row of the setup list in the Mutations view: its heading, a check or the start. */
export type SetupTreeRow = { readonly kind: 'setupHeader'; readonly folder: string } | SetupRow;

export function isSetupRow(row: { readonly kind: string }): row is SetupTreeRow {
  return row.kind === 'setupHeader' || row.kind === 'setupCheck' || row.kind === 'setupStart';
}

/** What the setup list needs of the rest of the extension. */
export interface SetupHost {
  readonly phpLocator: PhpLocator;
  /** The Testo runs of the history, newest first. */
  readonly runs: () => readonly ListedRun[];
  /** The built-in Mutation profile, which «Run All Tests with Mutation» runs (criterion 6). */
  readonly mutationProfile: vscode.TestRunProfile;
  /** Focuses the Mutations view. */
  readonly revealView: () => Thenable<unknown>;
  /** Leaves the run the Mutations view shows, for the list. */
  readonly showList: () => void;
  /** Whether the list is in sight: the Mutations view is open and shows no run. */
  readonly inSight: () => boolean;
}

interface CheckedFolder {
  readonly folder: vscode.WorkspaceFolder;
  readonly cwd: string;
  readonly checks: readonly SetupCheck[];
}

/** «Mutation testing setup» in the Mutations view while it shows no run (spec S13, criteria 12–15). */
export class MutationSetup {
  private checked: CheckedFolder | undefined;
  private readonly changedRows = new vscode.EventEmitter<void>();
  readonly onDidChange = this.changedRows.event;
  /** Runs the checks again only while the list is in sight, so a change spawns no `php -m` out of it (criterion 14). */
  private readonly checkRuns: LazyRefresh<CheckedFolder | undefined>;

  constructor(private readonly host: SetupHost) {
    this.checkRuns = new LazyRefresh({
      inSight: host.inSight,
      compute: async () => {
        const folder = this.folder();
        return folder === undefined ? undefined : this.check(folder);
      },
      apply: (checked) => {
        this.checked = checked;
        this.changedRows.fire();
      },
      delay: (task, ms) => {
        const timer = setTimeout(task, ms);
        return () => { clearTimeout(timer); };
      },
    });
  }

  register(): { dispose(): void }[] {
    const command = (fix: SetupFix, run: () => unknown): vscode.Disposable => vscode.commands.registerCommand(FIX_COMMANDS[fix], run);
    // Check (c)'s package and its registration, check (b)'s binary, and check (d)'s files (criterion 14).
    const watcher = vscode.workspace.createFileSystemWatcher(`**/{${[...INFECTION_CONFIG_NAMES, 'vendor/testo/bridge-infection/composer.json', 'vendor/infection/extension-installer/src/GeneratedExtensionsConfig.php', 'vendor/bin/infection'].join(',')}}`);
    const recheck = (): void => { this.recheck(); };
    let activeFolder = this.folder()?.uri.toString();
    return [
      this.changedRows,
      watcher,
      watcher.onDidCreate(recheck),
      watcher.onDidDelete(recheck),
      watcher.onDidChange(recheck),
      vscode.window.onDidEndTerminalShellExecution((event) => { if (event.terminal.name === INSTALL_TERMINAL) recheck(); }),
      vscode.window.onDidCloseTerminal((terminal) => { if (terminal.name === INSTALL_TERMINAL) recheck(); }),
      vscode.window.onDidChangeActiveTextEditor(() => {
        const now = this.folder()?.uri.toString();
        if (now !== activeFolder) {
          activeFolder = now;
          recheck();
        }
      }),
      vscode.workspace.onDidChangeWorkspaceFolders(recheck),
      vscode.workspace.onDidChangeConfiguration((event) => { if (event.affectsConfiguration('testo')) recheck(); }),
      vscode.commands.registerCommand(CHECK_SETUP_COMMAND, async () => {
        this.host.showList();
        await this.host.revealView();
        await this.refresh();
      }),
      command('openSettings', () => vscode.commands.executeCommand(`${SETTINGS_VIEW_ID}.focus`)),
      command('howToInstall', () => vscode.env.openExternal(vscode.Uri.parse(DRIVER_DOCS))),
      command('installInfection', () => this.install()),
      command('createConfig', () => this.createConfig()),
      command('runAllWithMutation', () => this.runAllWithMutation()),
    ];
  }

  /** The checks of the last run of them. */
  checks(): readonly SetupCheck[] {
    return this.checked?.checks ?? [];
  }

  /** Something the checks look at changed: runs them again once changes settle while the list is in sight, else the next time it is (criterion 14). */
  recheck(): void {
    this.checkRuns.changed();
  }

  /** The list came into sight: runs the checks if something changed since the last run. */
  seen(): void {
    this.checkRuns.seen();
  }

  /** The rows under [row]: the heading at the top, the checks and the start under it. */
  rows(row?: SetupTreeRow): SetupTreeRow[] {
    if (row === undefined) {
      this.seen();
    }
    const checked = this.checked;
    if (checked === undefined) {
      return [];
    }
    if (row === undefined) {
      return [{ kind: 'setupHeader', folder: checked.folder.name }];
    }
    return row.kind === 'setupHeader' ? setupRows(checked.checks) : [];
  }

  treeItem(row: SetupTreeRow): vscode.TreeItem {
    switch (row.kind) {
      case 'setupHeader': {
        const item = new vscode.TreeItem('Mutation testing setup', vscode.TreeItemCollapsibleState.Expanded);
        item.id = 'testo.setup';
        item.description = (vscode.workspace.workspaceFolders?.length ?? 0) > 1 ? row.folder : '';
        item.iconPath = new vscode.ThemeIcon('tools');
        item.contextValue = 'testoSetup';
        return item;
      }
      case 'setupStart': {
        const item = new vscode.TreeItem(row.label, vscode.TreeItemCollapsibleState.None);
        item.id = 'testo.setup.start';
        item.iconPath = new vscode.ThemeIcon('play', new vscode.ThemeColor('testing.runAction'));
        item.command = { command: FIX_COMMANDS.runAllWithMutation, title: FIX_LABELS.runAllWithMutation };
        item.contextValue = 'testoSetupStart';
        return item;
      }
      case 'setupCheck': {
        const { check } = row;
        const item = new vscode.TreeItem(check.text, vscode.TreeItemCollapsibleState.None);
        item.id = `testo.setup.${check.id}`;
        item.iconPath = check.passed
          ? new vscode.ThemeIcon('pass', new vscode.ThemeColor('testing.iconPassed'))
          : new vscode.ThemeIcon('error', new vscode.ThemeColor('testing.iconFailed'));
        item.contextValue = setupCheckContext(check);
        const [first] = check.fixes;
        if (first !== undefined) {
          // A click starts no test run unasked: «Run All Tests with Mutation» stays an inline action of the row.
          if (first !== 'runAllWithMutation') {
            item.command = { command: FIX_COMMANDS[first], title: FIX_LABELS[first] };
          }
          item.tooltip = `${check.text}\n\n${check.fixes.map((fix) => FIX_LABELS[fix]).join(' · ')}`;
        }
        return item;
      }
    }
  }

  /** Runs the checks for the folder of the active editor, else the first folder (criteria 12, 14). */
  refresh(): Promise<void> {
    return this.checkRuns.now();
  }

  private folder(): vscode.WorkspaceFolder | undefined {
    const active = vscode.window.activeTextEditor?.document.uri;
    return (active === undefined ? undefined : vscode.workspace.getWorkspaceFolder(active)) ?? vscode.workspace.workspaceFolders?.[0];
  }

  private async check(folder: vscode.WorkspaceFolder): Promise<CheckedFolder> {
    const settings = readSettings(folder.uri);
    const paths = runPathsOf(folder, settings);
    const executable = paths.executable;
    // Shown in the list and the install question, so in the host's own form.
    const cwd = path.normalize(paths.cwd);
    const php = await this.host.phpLocator.binaryOf(folder, settings);
    const { engine } = readCoverageSettings(folder.uri);
    const mapper = new PathMapper(settings.pathMappings.mappings, WINDOWS_HOST);
    const probe = hostProbe(settings, php, mapper.toContainer(paths.cwd), process.env, WINDOWS_HOST);
    const modules = engine === 'none' ? undefined : await listPhpModules(probe.file, cwd, probe.leading, undefined, probe.environment);
    const checks = setupChecks({
      cwd,
      testoExecutable: executable,
      php,
      engine,
      modules,
      newestRun: newestRunOf(this.host.runs(), folder.name),
      isFile: existsSync,
      readText,
    });
    return { folder, cwd, checks };
  }

  /** «Install Infection» (criterion 13): composer in a terminal of its own, after a modal question naming the command. */
  private async install(): Promise<void> {
    const cwd = this.checked?.cwd;
    if (cwd === undefined) {
      return;
    }
    const yes = 'Yes';
    if ((await vscode.window.showWarningMessage(installQuestion(cwd), { modal: true }, yes)) !== yes) {
      return;
    }
    const terminal = vscode.window.createTerminal({ name: INSTALL_TERMINAL, cwd });
    terminal.show();
    for (const command of INSTALL_COMMANDS) {
      terminal.sendText(command);
    }
  }

  /** «Create infection.json5» (criterion 13): the docs config, its sources from composer.json, then opened. */
  private async createConfig(): Promise<void> {
    const cwd = this.checked?.cwd;
    if (cwd === undefined) {
      return;
    }
    const file = path.join(cwd, CONFIG_FILE);
    try {
      writeFileSync(file, infectionConfigText(readText(path.join(cwd, 'composer.json'))), { flag: 'wx' });
    } catch (error) {
      void vscode.window.showErrorMessage(`Cannot create ${file}: ${error instanceof Error ? error.message : String(error)}`);
      return;
    }
    await this.refresh();
    await vscode.window.showTextDocument(vscode.Uri.file(file));
  }

  private async runAllWithMutation(): Promise<void> {
    await runWithProfile(this.host.mutationProfile, undefined);
    await this.refresh();
  }
}

function readText(file: string): string | undefined {
  try {
    return readFileSync(file, 'utf8');
  } catch {
    return undefined;
  }
}
