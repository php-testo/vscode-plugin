import * as vscode from 'vscode';
import { runWithProfile } from './profileRuns';
import { folderEnv, folderWriteLevel, type FolderSnapshot, type SettingsSnapshot } from '../form/model/drafts';
import { SETTING_KEYS, type FolderNames, type FormSection } from '../form/model/fields';
import { readFolderFilter } from '../testo/runPresets/activePreset';
import { FormModel } from '../form/model/formModel';
import { parseFormMessage, type FormHostMessage, type FormWebviewMessage } from '../form/protocol';
import { newNonce, panelHtml } from '../panel/html';
import type { FormTarget } from '../form/target';
import { serial } from '../serial';
import type { NamedProfiles } from './profiles';
import type { TestTree } from './testTree';

const TITLE = 'Testo Run Configurations';

/** The configuration target of each level a save writes a folder's keys to. */
const FOLDER_TARGET: Readonly<Record<ReturnType<typeof folderWriteLevel>, vscode.ConfigurationTarget>> = {
  workspaceFolder: vscode.ConfigurationTarget.WorkspaceFolder,
  workspace: vscode.ConfigurationTarget.Workspace,
};

/** Where a folder's keys are written (criterion 16), also by the Settings view of the Testo sidebar (spec S12, 21). */
export function folderTarget(): vscode.ConfigurationTarget {
  return FOLDER_TARGET[folderWriteLevel((vscode.workspace.workspaceFolders ?? []).length > 1)];
}

/** The editor tab «Testo Run Configurations» (spec S11, criteria 11–22); its edits live in [FormModel], here. */
/** The suite names and test types of a folder, and when the config reading changes them. */
export interface FormFolderNames {
  of(folder: vscode.WorkspaceFolder): FolderNames;
  readonly onDidChange: vscode.Event<unknown>;
}

export class ConfigForm implements vscode.Disposable {
  private panel: vscode.WebviewPanel | undefined;
  private model: FormModel | undefined;
  private saving = false;
  /** The section the next view scrolls to (criterion 23). */
  private reveal: FormSection | undefined;
  /** The form's messages and the close question, one at a time, so no two saves overlap. */
  private readonly queue = serial();
  private namesTimer: ReturnType<typeof setTimeout> | undefined;
  private readonly disposables: vscode.Disposable[] = [];

  constructor(
    private readonly extensionUri: vscode.Uri,
    private readonly controller: vscode.TestController,
    private readonly tree: TestTree,
    private readonly namedProfiles: NamedProfiles,
    /** The built-in Run profile, which Run uses for a folder's defaults (criterion 19). */
    private readonly runProfile: vscode.TestRunProfile,
    /** The suite names and test types Suite and Type offer, and when they change (spec S20, criteria 6, 7, 9). */
    private readonly folderNames: FormFolderNames,
  ) {
    this.disposables.push(
      vscode.workspace.onDidChangeConfiguration((event) => {
        if (event.affectsConfiguration('testo')) {
          this.settingsChanged();
        }
      }),
      tree.onDidChangeFiles(() => {
        this.namesChanged();
      }),
      folderNames.onDidChange(() => {
        this.namesChanged();
      }),
    );
  }

  /** Opens or reveals the tab at [target]; without one, at the folder defaults of the active editor's folder. */
  open(target: FormTarget = { folder: defaultFolder() }): void {
    this.model ??= new FormModel(readSnapshot());
    this.model.show(target);
    this.reveal = target.section;
    this.readNames(this.model);
    if (this.panel === undefined) {
      this.panel = this.createPanel();
    } else {
      this.panel.reveal();
    }
    this.post();
  }

  /** The tab's model, for the extension tests. */
  get state(): FormModel | undefined {
    return this.model;
  }

  /**
   * Hands [value] to the form as if its webview had posted it. Messages run one at a time in their order, so an edit
   * sent during a save applies to the saved drafts and a Run right after a Save finds that save done. The test run a
   * Run starts does not hold the queue; the promise settles once it ends.
   */
  async receive(value: unknown): Promise<void> {
    const handled = await this.queue(async (): Promise<{ readonly running?: Promise<void> }> => {
      const message = parseFormMessage(value);
      if (message === undefined || this.model === undefined) {
        return {};
      }
      const running = await this.handle(this.model, message);
      this.post();
      return running === undefined ? {} : { running };
    });
    await handled.running;
  }

  private createPanel(): vscode.WebviewPanel {
    const panel = vscode.window.createWebviewPanel('testo.runConfigurations', TITLE, vscode.ViewColumn.Active, {
      enableScripts: true,
      retainContextWhenHidden: true,
      localResourceRoots: [vscode.Uri.joinPath(this.extensionUri, 'dist'), vscode.Uri.joinPath(this.extensionUri, 'media')],
    });
    const webview = panel.webview;
    const uri = (...segments: string[]): string => webview.asWebviewUri(vscode.Uri.joinPath(this.extensionUri, ...segments)).toString();
    webview.html = panelHtml({
      cspSource: webview.cspSource,
      nonce: newNonce(),
      script: uri('dist', 'form.js'),
      styles: [uri('dist', 'codicon.css'), uri('media', 'form', 'form.css')],
      root: 'form',
    });
    webview.onDidReceiveMessage((value: unknown) => {
      void this.receive(value);
    });
    panel.onDidDispose(() => {
      this.panel = undefined;
      void this.queue(() => this.closed());
    });
    return panel;
  }

  /** Applies [message]; for a Run, the test run it started. */
  private async handle(model: FormModel, message: FormWebviewMessage): Promise<Promise<void> | undefined> {
    switch (message.type) {
      case 'ready':
        return;
      case 'select':
        model.select(message.id);
        return;
      case 'chooseFolder':
        model.chooseFolder(message.uri);
        return;
      case 'setName':
        model.setName(message.id, message.name);
        return;
      case 'setKinds':
        model.setKinds(message.id, message.kinds);
        return;
      case 'setField':
        model.setField(message.id, message.key, message.value);
        return;
      case 'add':
        model.add();
        return;
      case 'duplicate':
        model.duplicate();
        return;
      case 'remove':
        model.remove();
        return;
      case 'reload':
        model.reload();
        return;
      case 'save':
        await this.save(model);
        return;
      case 'run':
        return (await this.run(model))?.running;
    }
  }

  /** Writes the edits (criterion 16); a refused write keeps them (criterion 20). True when every write went through. */
  private async save(model: FormModel): Promise<boolean> {
    if (!model.canSave()) {
      return false;
    }
    const writes = model.writes();
    this.saving = true;
    try {
      for (const write of writes.folders) {
        await vscode.workspace
          .getConfiguration('testo', vscode.Uri.parse(write.uri))
          .update(write.key, write.value, folderTarget());
      }
      for (const [source, list] of Object.entries(writes.profiles)) {
        await vscode.workspace
          .getConfiguration('testo')
          .update('profiles', list, source === 'user' ? vscode.ConfigurationTarget.Global : vscode.ConfigurationTarget.Workspace);
      }
    } catch (error) {
      model.saveFailed(error instanceof Error ? error.message.replace(/\.$/, '') : String(error));
      return false;
    } finally {
      this.saving = false;
    }
    model.saved(readSnapshot());
    return true;
  }

  /** Saves, then runs the shown profile's Run kind, or a folder's built-in Run profile over its tests (criterion 19). */
  private async run(model: FormModel): Promise<{ readonly running: Promise<void> } | undefined> {
    const target = model.runTarget();
    if ('disabled' in target || !(await this.save(model))) {
      return undefined;
    }
    let profile = this.runProfile;
    if (target.kind !== 'folder') {
      const found = await this.namedProfiles.whenFound(target.name, 'run');
      if (found === undefined) {
        void vscode.window.showWarningMessage(`Testo: «${target.name}» is saved, but its run profile is not ready yet. Run it from the Test Explorer.`);
        return undefined;
      }
      profile = found;
    }
    const include = target.kind === 'folder' ? this.tree.itemsUnder(vscode.Uri.parse(target.uri)) : undefined;
    return { running: runWithProfile(profile, include) };
  }

  /** The tab closed: with edits, the question of criterion 22; Cancel reopens it with them. */
  private async closed(): Promise<void> {
    const model = this.model;
    if (model === undefined || !model.isDirty()) {
      this.model = undefined;
      return;
    }
    const choice = await vscode.window.showWarningMessage('Save the Testo run configurations?', { modal: true }, ...model.closeChoices());
    if (choice === 'Save' && (await this.save(model))) {
      this.model = undefined;
    } else if (choice === "Don't Save") {
      this.model = undefined;
    } else if (this.model === model) {
      this.panel = this.createPanel();
      this.post();
    }
  }

  private settingsChanged(): void {
    if (this.model !== undefined && !this.saving) {
      this.model.settingsChanged(readSnapshot());
      this.post();
    }
  }

  /** New names after a discovery or a config reading (criterion 14; spec S20, criterion 9), at most once per burst of changes. */
  private namesChanged(): void {
    if (this.panel === undefined || this.namesTimer !== undefined) {
      return;
    }
    this.namesTimer = setTimeout(() => {
      this.namesTimer = undefined;
      if (this.model !== undefined) {
        this.readNames(this.model);
      }
      this.post();
    }, 300);
  }

  private readNames(model: FormModel): void {
    model.setGroups(groupNames(this.controller));
    model.setFolderNames(Object.fromEntries((vscode.workspace.workspaceFolders ?? []).map((folder) => [folder.uri.toString(), this.folderNames.of(folder)])));
  }

  private post(): void {
    if (this.panel !== undefined && this.model !== undefined) {
      const message: FormHostMessage = { type: 'view', view: this.model.view(), ...(this.reveal === undefined ? {} : { reveal: this.reveal }) };
      this.reveal = undefined;
      void this.panel.webview.postMessage(message);
    }
  }

  dispose(): void {
    clearTimeout(this.namesTimer);
    for (const disposable of this.disposables) {
      disposable.dispose();
    }
    const panel = this.panel;
    this.panel = undefined;
    this.model = undefined;
    panel?.dispose();
  }
}

/** The URI of the active editor's workspace folder, else of the first one (criterion 11). */
export function defaultFolder(): string {
  const active = vscode.window.activeTextEditor?.document.uri;
  const folder = (active === undefined ? undefined : vscode.workspace.getWorkspaceFolder(active)) ?? vscode.workspace.workspaceFolders?.[0];
  return folder?.uri.toString() ?? '';
}

/** The settings the form edits, as `get` and `inspect` give them now. */
export function readSnapshot(): SettingsSnapshot {
  const folders = vscode.workspace.workspaceFolders ?? [];
  const inspected = vscode.workspace.getConfiguration('testo').inspect<unknown>('profiles');
  return {
    folders: folders.map((folder) => folderSnapshot(folder, folders.length > 1)),
    profiles: { user: inspected?.globalValue, workspace: inspected?.workspaceValue },
  };
}

function folderSnapshot(folder: vscode.WorkspaceFolder, multiRoot: boolean): FolderSnapshot {
  const configuration = vscode.workspace.getConfiguration('testo', folder.uri);
  return {
    uri: folder.uri.toString(),
    name: folder.name,
    values: Object.fromEntries(SETTING_KEYS.map((key) => [key, configuration.get<unknown>(key)])),
    filters: readFolderFilter((key) => configuration.get<unknown>(key)),
    ...folderEnv(configuration.inspect<unknown>('env') ?? {}, multiRoot),
  };
}

/**
 * The `#[Group]` names of the test tree: the tags of its items (spec S2, criteria 11, 25); with [folder], only of the
 * files in that workspace folder (spec S20, criterion 10).
 */
export function groupNames(controller: vscode.TestController, folder?: vscode.WorkspaceFolder): string[] {
  const names = new Set<string>();
  const visit = (items: vscode.TestItemCollection): void => {
    items.forEach((item) => {
      for (const tag of item.tags) {
        names.add(tag.id);
      }
      visit(item.children);
    });
  };
  if (folder === undefined) {
    visit(controller.items);
  } else {
    controller.items.forEach((item) => {
      if (item.uri !== undefined && vscode.workspace.getWorkspaceFolder(item.uri)?.index === folder.index) {
        item.tags.forEach((tag) => names.add(tag.id));
        visit(item.children);
      }
    });
  }
  return [...names];
}
