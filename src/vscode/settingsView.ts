import * as path from 'node:path';
import * as vscode from 'vscode';
import { browsedValue, editOf } from '../form/model/sidebarEdits';
import { isEditorKey, sidebarNotes, sidebarRows, sidebarWriteTarget, SIDEBAR_FIELDS, typedPhpPaths, type ShownPreset, type SidebarKey, type SidebarProblem, type SidebarValue } from '../form/model/sidebarFields';
import { presetEntries, presetSidebarValues, withInterpreter } from '../form/model/sidebarPreset';
import { parseSettingsMessage, type BrowseKey, type SettingsHostMessage, type SettingsView as SettingsViewData, type SettingsWebviewMessage } from '../form/sidebarProtocol';
import { newNonce, panelHtml } from '../panel/html';
import { readInterpreters, type FoundPreset } from '../testo/runPresets/presetProfile';
import { serial } from '../serial';
import { defaultFolder, folderTarget } from './configForm';
import type { PhpLocator } from './phpLocator';

/** The run presets the view lists and makes active (spec S14, criteria 9–11); `RunPresets` is one. */
export interface SettingsPresets {
  readonly list: readonly FoundPreset[];
  activeOf(folder: vscode.WorkspaceFolder): FoundPreset | undefined;
  setActive(folder: vscode.WorkspaceFolder, relativePath: string | undefined): Promise<void>;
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
  ) {
    this.disposables.push(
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
    switch (message.type) {
      case 'ready':
        break;
      case 'chooseFolder':
        if (folders().some((folder) => folder.uri.toString() === message.uri)) {
          this.picked = message.uri;
        }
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
    await this.presets.setActive(folder, relativePath === '' ? undefined : relativePath);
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
      return { folders: [], folder: '', presets: [], preset: '', rows: [], notes: {} };
    }
    this.picked = folder.uri.toString();
    const configuration = vscode.workspace.getConfiguration('testo', folder.uri);
    const preset = this.presets.activeOf(folder);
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
        values: preset === undefined ? folderValues : { ...presetSidebarValues(preset.values), ...folderValues },
        detectedPhp: await detected,
        typedPhp: typedPhpPaths(typed),
        problems: this.problems.get(folder.uri.toString()) ?? {},
        groups: this.groups(),
        ...(shown === undefined ? {} : { preset: shown }),
      }),
      notes: sidebarNotes(shown),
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

/** The value of [inspected] at the level the view writes to (`folderTarget`). */
function atTarget(inspected: { readonly workspaceValue?: unknown; readonly workspaceFolderValue?: unknown } | undefined): unknown {
  return folderTarget() === vscode.ConfigurationTarget.WorkspaceFolder ? inspected?.workspaceFolderValue : inspected?.workspaceValue;
}

function folders(): readonly vscode.WorkspaceFolder[] {
  return vscode.workspace.workspaceFolders ?? [];
}
