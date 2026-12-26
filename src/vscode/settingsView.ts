import { homedir } from 'node:os';
import * as path from 'node:path';
import * as vscode from 'vscode';
import { draftState, isDraftKey, presetFilePath, savedDraftFile, saveAsNameProblem, shownPresetValues, withDraftEdit, type PresetDraft } from '../form/model/presetDraft';
import { browsedValue, editOf } from '../form/model/sidebarEdits';
import { isEditorKey, sidebarNotes, sidebarRows, sidebarWriteTarget, SIDEBAR_FIELDS, typedPhpPaths, type ShownPreset, type SidebarKey, type SidebarProblem, type SidebarValue } from '../form/model/sidebarFields';
import { presetEntries, presetSidebarValues, withInterpreter } from '../form/model/sidebarPreset';
import { parseSettingsMessage, type BrowseKey, type PresetAction, type SettingsHostMessage, type SettingsView as SettingsViewData, type SettingsWebviewMessage } from '../form/sidebarProtocol';
import { newNonce, panelHtml } from '../panel/html';
import { readInterpreters, type FoundPreset } from '../testo/runPresets/presetProfile';
import { writeRunFile } from '../testo/runPresets/runFile';
import type { PresetValues } from '../testo/runPresets/values';
import { serial } from '../serial';
import { defaultFolder, folderTarget } from './configForm';
import type { PhpLocator } from './phpLocator';

/** The run presets the view lists, makes active and saves (spec S14, criteria 9–11, 13–16); `RunPresets` is one. */
export interface SettingsPresets {
  readonly list: readonly FoundPreset[];
  activeOf(folder: vscode.WorkspaceFolder): FoundPreset | undefined;
  /** The file stored as the folder's active preset, also while its preset is missing from the list for a moment. */
  activeFileOf(folder: vscode.WorkspaceFolder): string | undefined;
  setActive(folder: vscode.WorkspaceFolder, relativePath: string | undefined): Promise<void>;
  /** Reads the folder's presets again, as after a write the watcher has not reported yet. */
  refreshFolder(folder: vscode.WorkspaceFolder): Promise<void>;
  readonly onDidChange: vscode.Event<void>;
}

export const SETTINGS_VIEW_ID = 'testo.settings';

/** The Settings view of the Testo sidebar (spec S12, criteria 19–24; S14, 9–11, 20–24); its rows and checks live in `sidebarFields`. */
export class SettingsView implements vscode.WebviewViewProvider, vscode.Disposable {
  private view: vscode.WebviewView | undefined;
  /** The URI of the folder shown, once the user picked one (criterion 20). */
  private picked: string | undefined;
  /** The refused edits of each folder, by its URI (criterion 22). */
  private readonly problems = new Map<string, Partial<Record<SidebarKey, SidebarProblem>>>();
  /** The edits of the preset shown in each folder, by the folder's URI, until Save, Discard or Reload (S14, criterion 13). */
  private readonly drafts = new Map<string, PresetDraft>();
  /** Why the last Save, Save As… or Delete failed, until the next message (S14, criterion 19). */
  private error: string | undefined;
  /** The detected PHP of each folder, by its URI, until a `php` or `testo` setting changes. */
  private readonly detected = new Map<string, Promise<string | undefined>>();
  /** The webview's messages, one at a time, so a write ends before the next edit is read. */
  private readonly queue = serial();
  private readonly disposables: vscode.Disposable[] = [];

  constructor(
    private readonly extensionUri: vscode.Uri,
    private readonly phpLocator: Pick<PhpLocator, 'detected'>,
    /** Opens the S11 form at the folder defaults of the folder with this URI (criterion 24). */
    private readonly openOptions: (folder: string) => void,
    private readonly presets: SettingsPresets,
    /** The `#[Group]` names of the test tree (S14, criterion 22). */
    private readonly groups: () => readonly string[],
    /** Fires when the test tree changes, so the offered `#[Group]` names follow it. */
    groupsChanged: vscode.Event<unknown>,
  ) {
    this.disposables.push(
      groupsChanged(() => {
        void this.post();
      }),
      presets.onDidChange(() => {
        void this.post();
      }),
      vscode.workspace.onDidChangeConfiguration((event) => {
        if (event.affectsConfiguration('testo') || event.affectsConfiguration('php')) {
          this.detected.clear();
          this.dropChanged(event);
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
    const webview = view.webview;
    webview.options = {
      enableScripts: true,
      localResourceRoots: [vscode.Uri.joinPath(this.extensionUri, 'dist'), vscode.Uri.joinPath(this.extensionUri, 'media')],
    };
    const uri = (...segments: string[]): string => webview.asWebviewUri(vscode.Uri.joinPath(this.extensionUri, ...segments)).toString();
    webview.html = panelHtml({
      cspSource: webview.cspSource,
      nonce: newNonce(),
      script: uri('dist', 'settings.js'),
      styles: [uri('dist', 'codicon.css'), uri('media', 'settings', 'settings.css')],
      root: 'settings',
    });
    this.disposables.push(
      webview.onDidReceiveMessage((value: unknown) => {
        void this.receive(value);
      }),
      view.onDidChangeVisibility(() => {
        if (!view.visible) {
          // Closing the view while the shown preset is edited asks as a change of entry does (S14, criterion 17).
          void this.queue(async () => {
            const folder = this.shownFolder();
            // Cancel keeps the edited preset shown (criterion 17), so the view comes back.
            if (folder !== undefined && !(await this.leave(folder))) {
              view.show(true);
            }
          });
        }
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
    const message = parseSettingsMessage(value);
    if (message !== undefined) {
      await this.queue(() => this.handle(message));
    }
  }

  /** What the view shows now, for the extension tests. */
  async state(): Promise<SettingsViewData> {
    return await this.viewData();
  }

  private async handle(message: SettingsWebviewMessage): Promise<void> {
    if (message.type !== 'ready') {
      this.error = undefined;
    }
    switch (message.type) {
      case 'ready':
        break;
      case 'chooseFolder': {
        const shown = this.shownFolder();
        if (folders().some((folder) => folder.uri.toString() === message.uri) && (shown === undefined || (await this.leave(shown)))) {
          this.picked = message.uri;
        }
        break;
      }
      case 'save':
      case 'saveAs':
      case 'delete':
      case 'reload':
        await this.act(message.type);
        break;
      case 'choosePreset':
        await this.choosePreset(message.preset);
        break;
      case 'set':
        await this.write(message.key, message.value);
        break;
      case 'browse':
        await this.browse(message.key);
        break;
      case 'allOptions':
        await this.allOptions();
        return;
    }
    await this.post();
  }

  /** A refused edit gives way to a change of its key made elsewhere (criterion 23). */
  private dropChanged(event: vscode.ConfigurationChangeEvent): void {
    for (const [uri, problems] of this.problems) {
      for (const key of Object.keys(problems) as SidebarKey[]) {
        if (event.affectsConfiguration(`testo.${key}`, vscode.Uri.parse(uri))) {
          Reflect.deleteProperty(problems, key);
        }
      }
    }
  }

  /** Makes the entry of [relativePath] the shown folder's active one; empty is «Default» (S14, criteria 10, 11). */
  private async choosePreset(relativePath: string): Promise<void> {
    const folder = this.shownFolder();
    if (folder === undefined || (relativePath !== '' && !this.presetsOf(folder).some((preset) => preset.relativePath === relativePath))) {
      return;
    }
    if (relativePath === (this.presets.activeOf(folder)?.relativePath ?? '') || !(await this.leave(folder))) {
      return;
    }
    await this.presets.setActive(folder, relativePath === '' ? undefined : relativePath);
  }

  /** The edits of the preset [folder] shows, while they differ from its file (criteria 13, 18). */
  private shownDraft(folder: vscode.WorkspaceFolder): { readonly preset: FoundPreset; readonly draft: PresetDraft; readonly changedOnDisk: boolean } | undefined {
    const preset = this.presets.activeOf(folder);
    const draft = this.drafts.get(folder.uri.toString());
    const state = draftState(draft, preset, this.presets.activeFileOf(folder));
    if (!state.keep) {
      this.drafts.delete(folder.uri.toString());
    }
    if (!state.keep || preset === undefined || draft === undefined) {
      return undefined;
    }
    return { preset, draft, changedOnDisk: state.changedOnDisk };
  }

  /**
   * Whether the view may leave the preset [folder] shows (criterion 17): at once when it is not edited, else as the user
   * answers «Save changes to «<name>»?»: Save writes it first, Discard drops the edits, Cancel stays.
   */
  private async leave(folder: vscode.WorkspaceFolder): Promise<boolean> {
    const shown = this.shownDraft(folder);
    if (shown === undefined) {
      return true;
    }
    const answer = await vscode.window.showWarningMessage(`Save changes to «${shown.preset.name}»?`, { modal: true }, 'Save', 'Discard');
    if (answer === 'Save') {
      return await this.save(folder, shown.preset, shown.draft);
    }
    if (answer === 'Discard') {
      this.drafts.delete(folder.uri.toString());
      return true;
    }
    return false;
  }

  /** Save, Save As…, Delete or Reload of the shown preset (criteria 13, 15, 16, 18). */
  private async act(action: PresetAction): Promise<void> {
    const folder = this.shownFolder();
    if (folder === undefined) {
      return;
    }
    const preset = this.presets.activeOf(folder);
    const shown = this.shownDraft(folder);
    switch (action) {
      case 'save':
        if (preset !== undefined && shown !== undefined) {
          await this.save(folder, preset, shown.draft);
        }
        return;
      case 'saveAs':
        await this.saveAs(folder, shown?.draft.values ?? preset?.values);
        return;
      case 'delete':
        if (preset !== undefined) {
          await this.delete(folder, preset);
        }
        return;
      case 'reload':
        this.drafts.delete(folder.uri.toString());
        return;
    }
  }

  /** Writes [draft] over [preset]'s file as it is now; false, with the reason shown, when that fails (criteria 14, 18, 19). */
  private async save(folder: vscode.WorkspaceFolder, preset: FoundPreset, draft: PresetDraft): Promise<boolean> {
    const file = vscode.Uri.file(path.join(folder.uri.fsPath, preset.relativePath));
    try {
      const saved = savedDraftFile(new TextDecoder().decode(await vscode.workspace.fs.readFile(file)), draft, presetContext(folder));
      if ('reason' in saved) {
        throw new Error(saved.reason);
      }
      await vscode.workspace.fs.writeFile(file, new TextEncoder().encode(saved.text));
    } catch (error) {
      this.error = `Testo: «${preset.name}» could not be saved to ${preset.relativePath}: ${reasonOf(error)}`;
      return false;
    }
    this.drafts.delete(folder.uri.toString());
    await this.presets.refreshFolder(folder);
    return true;
  }

  /**
   * «Save As…»: a new `.run/<name>.run.xml` with [values], the shown preset's, or the folder's on «Default», which becomes
   * the shown entry (criterion 15). An edited preset keeps its file as it was.
   */
  private async saveAs(folder: vscode.WorkspaceFolder, values: PresetValues | undefined): Promise<void> {
    const names = this.presetsOf(folder).map((preset) => preset.name);
    const fileOf = (name: string): vscode.Uri => vscode.Uri.file(path.join(folder.uri.fsPath, presetFilePath(name)));
    const exists = async (name: string): Promise<boolean> => (await Promise.resolve(vscode.workspace.fs.stat(fileOf(name))).catch(() => undefined)) !== undefined;
    const typed = await vscode.window.showInputBox({
      title: 'Save Preset As',
      prompt: `A preset name; the preset is saved to .run/<name>.run.xml in ${folder.name}.`,
      validateInput: async (name) => saveAsNameProblem(name, names, name.trim() !== '' && (await exists(name))),
    });
    if (typed === undefined) {
      return;
    }
    const name = typed.trim();
    const problem = saveAsNameProblem(name, names, await exists(name));
    const configuration = vscode.workspace.getConfiguration('testo', folder.uri);
    const shown = shownPresetValues(values, {
      config: configuration.get<unknown>('config'),
      'coverage.engine': configuration.get<unknown>('coverage.engine'),
      'coverage.level': configuration.get<unknown>('coverage.level'),
    });
    try {
      if (problem !== undefined) {
        throw new Error(problem);
      }
      await vscode.workspace.fs.createDirectory(vscode.Uri.file(path.join(folder.uri.fsPath, '.run')));
      await vscode.workspace.fs.writeFile(fileOf(name), new TextEncoder().encode(writeRunFile(name, shown, presetContext(folder))));
    } catch (error) {
      this.error = `Testo: preset «${name}» could not be saved: ${reasonOf(error)}`;
      return;
    }
    this.drafts.delete(folder.uri.toString());
    await this.presets.refreshFolder(folder);
    await this.presets.setActive(folder, presetFilePath(name));
  }

  /** «Delete»: after a modal Yes, [preset]'s file goes to the trash and «Default» is shown (criterion 16). */
  private async delete(folder: vscode.WorkspaceFolder, preset: FoundPreset): Promise<void> {
    const answer = await vscode.window.showWarningMessage(`Delete preset «${preset.name}» (${preset.relativePath})?`, { modal: true }, 'Yes');
    if (answer !== 'Yes') {
      return;
    }
    try {
      await vscode.workspace.fs.delete(vscode.Uri.file(path.join(folder.uri.fsPath, preset.relativePath)), { useTrash: true });
    } catch (error) {
      this.error = `Testo: preset «${preset.name}» could not be deleted: ${reasonOf(error)}`;
      return;
    }
    this.drafts.delete(folder.uri.toString());
    await this.presets.setActive(folder, undefined);
    await this.presets.refreshFolder(folder);
  }

  /** «All options…»: the shown preset's file, or the S11 form at the folder defaults (S14, criterion 24). */
  private async allOptions(): Promise<void> {
    const folder = this.shownFolder();
    const preset = folder === undefined ? undefined : this.presets.activeOf(folder);
    if (folder === undefined || preset === undefined) {
      this.openOptions(folder?.uri.toString() ?? '');
      return;
    }
    const file = path.join(folder.uri.fsPath, preset.relativePath);
    try {
      await vscode.window.showTextDocument(vscode.Uri.file(file));
    } catch (error) {
      // The file may be gone a moment before the watcher reports it.
      void vscode.window.showErrorMessage(`Testo: ${preset.relativePath} could not be opened: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  /**
   * Writes [raw] where an edit of [key] goes (S14, criteria 21, 23): the folder settings (`S12:` 21) or the interpreter
   * map of the shown preset; or keeps it with the reason it was refused (`S12:` 22).
   */
  private async write(key: SidebarKey, raw: SidebarValue): Promise<void> {
    const folder = this.shownFolder();
    if (folder === undefined) {
      return;
    }
    const preset = this.presets.activeOf(folder);
    const target = sidebarWriteTarget(key, preset?.values);
    if (target === 'none') {
      return;
    }
    if (target === 'preset') {
      // A preset's edit waits for Save (criterion 13).
      if (preset !== undefined && isDraftKey(key)) {
        const base = this.shownDraft(folder)?.draft ?? { relativePath: preset.relativePath, base: preset.values, values: preset.values };
        this.drafts.set(folder.uri.toString(), { ...base, values: withDraftEdit(base.values, key, raw) });
      }
      return;
    }
    const problems = this.problems.get(folder.uri.toString()) ?? {};
    this.problems.set(folder.uri.toString(), problems);
    const edit = editOf(key, raw);
    if ('reason' in edit) {
      problems[key] = { typed: raw, reason: edit.reason };
      return;
    }
    const name = preset?.values.interpreterName;
    try {
      const configuration = vscode.workspace.getConfiguration('testo', folder.uri);
      if (target === 'interpreter' && name !== undefined) {
        // The combo box's first entry is the name itself: choosing it again maps nothing.
        if (typeof edit.value === 'string') {
          await configuration.update('phpInterpreters', withInterpreter(atTarget(configuration.inspect<unknown>('phpInterpreters')), name, edit.value), folderTarget());
        }
      } else {
        await configuration.update(key, edit.value, folderTarget());
      }
      Reflect.deleteProperty(problems, key);
    } catch (error) {
      problems[key] = { typed: raw, reason: error instanceof Error ? error.message : String(error) };
    }
  }

  /** «Browse…»: a PHP binary is written as picked; a config file inside the folder relative to it. */
  private async browse(key: BrowseKey): Promise<void> {
    const folder = this.shownFolder();
    if (folder === undefined) {
      return;
    }
    const picked = await vscode.window.showOpenDialog({
      canSelectFiles: true,
      canSelectFolders: false,
      canSelectMany: false,
      defaultUri: folder.uri,
      title: key === 'php' ? 'PHP interpreter' : 'Testo configuration file',
      ...(key === 'config' ? { filters: { PHP: ['php'] } } : {}),
    });
    const file = picked?.[0]?.fsPath;
    if (file === undefined) {
      return;
    }
    await this.write(key, browsedValue(key, folder.uri.fsPath, file));
  }

  /** The picked folder while it is open, else the active editor's folder, else the first (criterion 20). */
  private shownFolder(): vscode.WorkspaceFolder | undefined {
    const all = folders();
    const wanted = this.picked ?? defaultFolder();
    return all.find((folder) => folder.uri.toString() === wanted) ?? all[0];
  }

  private async viewData(): Promise<SettingsViewData> {
    const all = folders();
    const folder = this.shownFolder();
    if (folder === undefined) {
      return { folders: [], folder: '', presets: [], preset: '', rows: [], notes: {}, edited: false, changedOnDisk: false };
    }
    this.picked = folder.uri.toString();
    const configuration = vscode.workspace.getConfiguration('testo', folder.uri);
    const preset = this.presets.activeOf(folder);
    const draft = this.shownDraft(folder);
    const presetValues = draft?.draft.values ?? preset?.values;
    let detected = this.detected.get(folder.uri.toString());
    if (detected === undefined) {
      detected = this.phpLocator.detected(folder).catch(() => undefined);
      this.detected.set(folder.uri.toString(), detected);
    }
    const typed = all.flatMap((each) => {
      const inspected = vscode.workspace.getConfiguration('testo', each.uri).inspect<unknown>('php');
      return [inspected?.workspaceValue, inspected?.workspaceFolderValue];
    });
    // The PHP and the editor switches are the folder's also while a preset is shown (S14, criteria 10, 21).
    const folderValues = Object.fromEntries(
      SIDEBAR_FIELDS.filter((field) => preset === undefined || field.key === 'php' || isEditorKey(field.key)).map((field) => [field.key, configuration.get<unknown>(field.key)]),
    );
    const shown: ShownPreset | undefined =
      preset === undefined
        ? undefined
        : {
            interpreterName: preset.values.interpreterName,
            interpreterPath: preset.values.interpreterName === undefined ? undefined : readInterpreters(configuration.get<unknown>('phpInterpreters'))[preset.values.interpreterName],
          };
    return {
      folders: all.map((each) => ({ uri: each.uri.toString(), name: each.name })),
      folder: folder.uri.toString(),
      presets: presetEntries(this.presets.list, folder.uri.fsPath),
      preset: preset?.relativePath ?? '',
      rows: sidebarRows({
        values: presetValues === undefined ? folderValues : { ...presetSidebarValues(presetValues), ...folderValues },
        detectedPhp: await detected,
        typedPhp: typedPhpPaths(typed),
        problems: this.problems.get(folder.uri.toString()) ?? {},
        groups: this.groups(),
        ...(shown === undefined ? {} : { preset: shown }),
      }),
      notes: sidebarNotes(shown),
      edited: draft !== undefined,
      changedOnDisk: draft?.changedOnDisk ?? false,
      ...(this.error === undefined ? {} : { error: this.error }),
    };
  }

  private presetsOf(folder: vscode.WorkspaceFolder): readonly FoundPreset[] {
    return this.presets.list.filter((preset) => preset.folder === folder.uri.fsPath);
  }

  private async post(): Promise<void> {
    const view = this.view;
    if (view === undefined) {
      return;
    }
    const message: SettingsHostMessage = { type: 'view', view: await this.viewData() };
    await view.webview.postMessage(message);
  }

  dispose(): void {
    for (const disposable of this.disposables) {
      disposable.dispose();
    }
    this.view = undefined;
  }
}

/** Where the path macros of [folder]'s presets point (S14, criterion 4). */
function presetContext(folder: vscode.WorkspaceFolder): { readonly folder: string; readonly home: string } {
  return { folder: folder.uri.fsPath, home: homedir() };
}

function reasonOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** The value of [inspected] at the level the view writes to (`folderTarget`). */
function atTarget(inspected: { readonly workspaceValue?: unknown; readonly workspaceFolderValue?: unknown } | undefined): unknown {
  return folderTarget() === vscode.ConfigurationTarget.WorkspaceFolder ? inspected?.workspaceFolderValue : inspected?.workspaceValue;
}

function folders(): readonly vscode.WorkspaceFolder[] {
  return vscode.workspace.workspaceFolders ?? [];
}
