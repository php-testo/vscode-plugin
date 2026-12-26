import * as vscode from 'vscode';
import { parseInfectionOptionsMessage, type InfectionOptionsHostMessage, type InfectionOptionsView as InfectionOptionsData, type InfectionOptionsWebviewMessage } from '../form/infectionProtocol';
import { INFECTION_OPTION_FIELDS, infectionOptionEdit, infectionOptionRows, infectionOptionsNote, type InfectionOptionKey, type InfectionOptionsInput } from '../form/model/infectionFields';
import type { SidebarProblem } from '../form/model/sidebarFields';
import { serial } from '../serial';
import { dropChangedProblems, loadSettingsPage, openPresetFile, shownFolderOf, workspaceFolders, writeFolderSetting } from './folderSettingsPage';
import type { SettingsPresets } from './settingsView';

export const INFECTION_OPTIONS_VIEW_ID = 'testo.infectionOptions';

/** «Infection Options» of the Mutations container (spec S17, criteria 2–8); its rows and checks live in `infectionFields`. */
export class InfectionOptionsView implements vscode.WebviewViewProvider, vscode.Disposable {
  private view: vscode.WebviewView | undefined;
  /** The URI of the folder shown, once the user picked one (criterion 3). */
  private picked: string | undefined;
  /** The refused edits of each folder, by its URI (criterion 5). */
  private readonly problems = new Map<string, Partial<Record<InfectionOptionKey, SidebarProblem>>>();
  /** The webview's messages, one at a time, so a write ends before the next edit is read. */
  private readonly queue = serial();
  private readonly disposables: vscode.Disposable[] = [];

  constructor(
    private readonly extensionUri: vscode.Uri,
    /** Opens the S11 form at the folder defaults of the folder with this URI (criterion 7). */
    private readonly openOptions: (folder: string) => void,
    /** The folder's active preset, whose values the view shows read-only (criterion 8). */
    private readonly presets: Pick<SettingsPresets, 'activeOf' | 'onDidChange'>,
  ) {
    this.disposables.push(
      presets.onDidChange(() => {
        void this.post();
      }),
      vscode.workspace.onDidChangeConfiguration((event) => {
        if (event.affectsConfiguration('testo.infection')) {
          dropChangedProblems(this.problems, event);
          void this.post();
        }
      }),
      vscode.workspace.onDidChangeWorkspaceFolders(() => {
        void this.post();
      }),
    );
  }

  resolveWebviewView(view: vscode.WebviewView): void {
    this.view = view;
    loadSettingsPage(view.webview, this.extensionUri, 'infection-options');
    this.disposables.push(
      view.webview.onDidReceiveMessage((value: unknown) => {
        void this.receive(value);
      }),
      view.onDidDispose(() => {
        if (this.view === view) {
          this.view = undefined;
        }
      }),
    );
  }

  /** Hands [value] to the view as if its webview had posted it; resolves once it is handled. */
  async receive(value: unknown): Promise<void> {
    const message = parseInfectionOptionsMessage(value);
    if (message !== undefined) {
      await this.queue(() => this.handle(message));
    }
  }

  /** What the view shows now, for the extension tests. */
  state(): InfectionOptionsData {
    return this.viewData();
  }

  private async handle(message: InfectionOptionsWebviewMessage): Promise<void> {
    switch (message.type) {
      case 'ready':
        break;
      case 'chooseFolder':
        if (workspaceFolders().some((folder) => folder.uri.toString() === message.uri)) {
          this.picked = message.uri;
        }
        break;
      case 'set':
        await this.write(message.key, message.value);
        break;
      case 'allOptions':
        await this.allOptions();
        return;
    }
    await this.post();
  }

  /** «Edit Infection Options…»: the active preset's file (criterion 8), or the S11 form at the folder defaults (criterion 7). */
  private async allOptions(): Promise<void> {
    const folder = shownFolderOf(this.picked);
    const preset = folder === undefined ? undefined : this.presets.activeOf(folder);
    if (folder === undefined || preset === undefined) {
      this.openOptions(folder?.uri.toString() ?? '');
      return;
    }
    await openPresetFile(folder, preset.relativePath);
  }

  /** Writes an edit to the folder's `testo.infection.*` (criterion 4), or keeps it with the reason it was refused (criterion 5). */
  private async write(key: InfectionOptionKey, raw: string | boolean): Promise<void> {
    const folder = shownFolderOf(this.picked);
    // The rows of an active preset are disabled; the folder settings would not reach its runs (criterion 8).
    if (folder === undefined || this.presets.activeOf(folder) !== undefined) {
      return;
    }
    const problems = this.problems.get(folder.uri.toString()) ?? {};
    this.problems.set(folder.uri.toString(), problems);
    const edit = infectionOptionEdit(key, raw);
    const failure = 'reason' in edit ? edit.reason : await writeFolderSetting(folder, key, edit.value);
    if (failure === undefined) {
      Reflect.deleteProperty(problems, key);
    } else {
      problems[key] = { typed: raw, reason: failure };
    }
  }

  private viewData(): InfectionOptionsData {
    const folder = shownFolderOf(this.picked);
    if (folder === undefined) {
      return { folders: [], folder: '', rows: [] };
    }
    this.picked = folder.uri.toString();
    const configuration = vscode.workspace.getConfiguration('testo', folder.uri);
    const preset = this.presets.activeOf(folder);
    const input: InfectionOptionsInput = {
      values: Object.fromEntries(INFECTION_OPTION_FIELDS.map((field) => [field.key, configuration.get<unknown>(field.key)])),
      problems: this.problems.get(folder.uri.toString()) ?? {},
      ...(preset === undefined ? {} : { preset: { name: preset.name, infection: preset.values.infection } }),
    };
    const note = infectionOptionsNote(input);
    return {
      folders: workspaceFolders().map((each) => ({ uri: each.uri.toString(), name: each.name })),
      folder: folder.uri.toString(),
      rows: infectionOptionRows(input),
      ...(note === undefined ? {} : { note }),
    };
  }

  private async post(): Promise<void> {
    const view = this.view;
    if (view === undefined) {
      return;
    }
    const message: InfectionOptionsHostMessage = { type: 'view', view: this.viewData() };
    await view.webview.postMessage(message);
  }

  dispose(): void {
    for (const disposable of this.disposables) {
      disposable.dispose();
    }
    this.view = undefined;
  }
}
