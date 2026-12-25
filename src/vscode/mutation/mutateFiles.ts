import { statSync } from 'node:fs';
import * as path from 'node:path';
import * as vscode from 'vscode';
import { coalesce } from '../../coalesce';
import { hostPathOf } from '../../testo/infection/container';
import { mutatablePaths, mutateRefusal, mutateSourceRun, mutateTarget, readMutateSource, type MutateSource } from '../../testo/infection/mutateTarget';
import { PathMapper } from '../../testo/pathMapping';
import type { ListedRun } from '../../testo/runFolders';
import { readSettings } from '../settings';
import type { MutationStarter } from './mutationStarter';

/** The paths «Mutate» shows for, as `resourcePath` gives them. */
const TARGETS_KEY = 'testo.mutate.targets';
/** The paths whose source run is busy: «Mutate» is disabled there. */
const BUSY_KEY = 'testo.mutate.busy';

/**
 * «Mutate This File» and «Mutate This Folder» in the editor and Explorer menus (spec S9, criterion 2, Q7): a mutation
 * run narrowed to a file or folder the newest ready run of its workspace folder covered.
 */
export class MutateFiles {
  /** The covered files of each source run read, by run folder; emptied on each history change. */
  private readonly sources = new Map<string, MutateSource>();
  private shown = '';
  private readonly requestSync = coalesce(
    () => {
      this.sync();
    },
    (task) => setTimeout(task, 0),
  );

  constructor(
    private readonly runs: () => readonly ListedRun[],
    private readonly starter: MutationStarter,
  ) {}

  register(historyChanged: vscode.Event<unknown>): vscode.Disposable[] {
    this.starter.onBusyChange = () => { this.requestSync(); };
    this.requestSync();
    return [
      historyChanged(() => { this.refresh(); }),
      vscode.workspace.onDidChangeWorkspaceFolders(() => { this.requestSync(); }),
      vscode.workspace.onDidChangeConfiguration((event) => {
        if (event.affectsConfiguration('testo')) {
          this.sources.clear();
          this.requestSync();
        }
      }),
      vscode.commands.registerCommand('testo.mutateFile', (uri?: vscode.Uri) => this.mutate(uri)),
      vscode.commands.registerCommand('testo.mutateFolder', (uri?: vscode.Uri) => this.mutate(uri)),
    ];
  }

  /** The history changed outside an archive, such as a deleted run. */
  refresh(): void {
    this.sources.clear();
    this.requestSync();
  }

  private sourceOf(folder: vscode.WorkspaceFolder): MutateSource | undefined {
    const found = mutateSourceRun(this.runs(), folder.name);
    if (found === undefined) {
      return undefined;
    }
    const known = this.sources.get(found.runFolder);
    if (known !== undefined) {
      return known;
    }
    const mapper = new PathMapper(readSettings(folder.uri).pathMappings.mappings, process.platform === 'win32');
    // An index it could not read is read again next time.
    const read = readMutateSource(found, hostPathOf(mapper));
    if (read !== undefined) {
      this.sources.set(found.runFolder, read);
    }
    return read;
  }

  private sync(): void {
    const targets: string[] = [];
    const busy: string[] = [];
    for (const folder of vscode.workspace.workspaceFolders ?? []) {
      const source = this.sourceOf(folder);
      if (source === undefined) {
        continue;
      }
      const paths = mutatablePaths(source, folder.uri.fsPath).map((each) => vscode.Uri.file(each).fsPath);
      targets.push(...paths);
      if (this.starter.isBusy(source.runFolder, source.processIndex)) {
        busy.push(...paths);
      }
    }
    const key = `${targets.join('\n')}\0${busy.join('\n')}`;
    if (key !== this.shown) {
      this.shown = key;
      void vscode.commands.executeCommand('setContext', TARGETS_KEY, targets);
      void vscode.commands.executeCommand('setContext', BUSY_KEY, busy);
    }
  }

  /** Mutates the file or folder of the menu, or the active editor's file. */
  private async mutate(uri: vscode.Uri | undefined): Promise<string | undefined> {
    const selected = uri ?? vscode.window.activeTextEditor?.document.uri;
    const folder = selected === undefined ? undefined : vscode.workspace.getWorkspaceFolder(selected);
    if (selected === undefined || folder === undefined) {
      return undefined;
    }
    const source = this.sourceOf(folder);
    const target = source === undefined ? undefined : mutateTarget(source, selected.fsPath, isDirectory(selected.fsPath));
    if (target === undefined) {
      const text = mutateRefusal(path.basename(selected.fsPath), source?.label);
      void vscode.window.showInformationMessage(text);
      return text;
    }
    return this.starter.startNarrowed(target);
  }
}

function isDirectory(file: string): boolean {
  try {
    return statSync(file).isDirectory();
  } catch {
    return false;
  }
}
