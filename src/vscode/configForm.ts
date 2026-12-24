import * as vscode from 'vscode';
import type { FolderSnapshot, SettingsSnapshot, WiderVariable } from '../form/model/drafts';
import { SETTING_KEYS } from '../form/model/fields';
import { FormModel } from '../form/model/formModel';
import { parseFormMessage, type FormHostMessage, type FormWebviewMessage } from '../form/protocol';
import { newNonce, panelHtml } from '../panel/html';
import type { NamedProfiles } from './profiles';
import type { TestTree } from './testTree';

const TITLE = 'Testo Run Configurations';

/** Where the form opens: a named profile, or a folder's defaults (spec S11, criterion 11). */
export type FormTarget = { readonly profile: string } | { readonly folder: string };

/** The editor tab «Testo Run Configurations» (spec S11, criteria 11–22); its edits live in [FormModel], here. */
export class ConfigForm implements vscode.Disposable {
  private panel: vscode.WebviewPanel | undefined;
  private model: FormModel | undefined;
  private saving = false;
  private queue: Promise<void> = Promise.resolve();
  private groupsTimer: ReturnType<typeof setTimeout> | undefined;
  private readonly disposables: vscode.Disposable[] = [];

  constructor(
    private readonly extensionUri: vscode.Uri,
    private readonly controller: vscode.TestController,
    private readonly tree: TestTree,
    private readonly namedProfiles: NamedProfiles,
    /** The built-in Run profile, which Run uses for a folder's defaults (criterion 19). */
    private readonly runProfile: vscode.TestRunProfile,
  ) {
    this.disposables.push(
      vscode.workspace.onDidChangeConfiguration((event) => {
        if (event.affectsConfiguration('testo')) {
          this.settingsChanged();
        }
      }),
      tree.onDidChangeFiles(() => {
        this.groupsChanged();
      }),
    );
  }

  /** Opens or reveals the tab at [target]; without one, at the folder defaults of the active editor's folder. */
  open(target: FormTarget = { folder: defaultFolder() }): void {
    this.model ??= new FormModel(readSnapshot());
    this.model.show(target);
    this.model.setGroups(groupNames(this.controller));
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
    const handled = this.queue.then(async (): Promise<{ readonly running?: Promise<void> }> => {
      const message = parseFormMessage(value);
      if (message === undefined || this.model === undefined) {
        return {};
      }
      const running = await this.handle(this.model, message);
      this.post();
      return running === undefined ? {} : { running };
    });
    this.queue = handled.then(
      () => undefined,
      () => undefined,
    );
    await (await handled).running;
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
      void this.closed();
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
    const multiRoot = (vscode.workspace.workspaceFolders ?? []).length > 1;
    this.saving = true;
    try {
      for (const write of writes.folders) {
        await vscode.workspace
          .getConfiguration('testo', vscode.Uri.parse(write.uri))
          .update(write.key, write.value, multiRoot ? vscode.ConfigurationTarget.WorkspaceFolder : vscode.ConfigurationTarget.Workspace);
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
    const cancellation = new vscode.CancellationTokenSource();
    const running = Promise.resolve(profile.runHandler(new vscode.TestRunRequest(include, undefined, profile), cancellation.token)).finally(() => {
      cancellation.dispose();
    });
    return { running };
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

  /** New `#[Group]` names after a discovery (criterion 14), at most once per burst of file changes. */
  private groupsChanged(): void {
    if (this.panel === undefined || this.groupsTimer !== undefined) {
      return;
    }
    this.groupsTimer = setTimeout(() => {
      this.groupsTimer = undefined;
      this.model?.setGroups(groupNames(this.controller));
      this.post();
    }, 300);
  }

  private post(): void {
    if (this.panel !== undefined && this.model !== undefined) {
      const message: FormHostMessage = { type: 'view', view: this.model.view() };
      void this.panel.webview.postMessage(message);
    }
  }

  dispose(): void {
    clearTimeout(this.groupsTimer);
    for (const disposable of this.disposables) {
      disposable.dispose();
    }
    const panel = this.panel;
    this.panel = undefined;
    this.model = undefined;
    panel?.dispose();
  }
}

/** The folder of the active editor, else the first workspace folder (criterion 11). */
function defaultFolder(): string {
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
  const env = configuration.inspect<unknown>('env');
  const own = stringMap(multiRoot ? env?.workspaceFolderValue : env?.workspaceValue);
  const levels: [string, unknown][] = multiRoot ? [['User', env?.globalValue], ['Workspace', env?.workspaceValue]] : [['User', env?.globalValue]];
  const wider = new Map<string, WiderVariable>();
  for (const [level, value] of levels) {
    for (const [name, variable] of Object.entries(stringMap(value))) {
      wider.set(name, { name, value: variable, level: level as WiderVariable['level'] });
    }
  }
  return {
    uri: folder.uri.toString(),
    name: folder.name,
    values: Object.fromEntries(SETTING_KEYS.map((key) => [key, configuration.get<unknown>(key)])),
    ownEnv: own,
    widerEnv: [...wider.values()],
  };
}

function stringMap(value: unknown): Record<string, string> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? Object.fromEntries(Object.entries(value).filter((entry): entry is [string, string] => typeof entry[1] === 'string'))
    : {};
}

/** The `#[Group]` names of the test tree: the tags of its items (spec S2, criteria 11, 25). */
function groupNames(controller: vscode.TestController): string[] {
  const names = new Set<string>();
  const visit = (items: vscode.TestItemCollection): void => {
    items.forEach((item) => {
      for (const tag of item.tags) {
        names.add(tag.id);
      }
      visit(item.children);
    });
  };
  visit(controller.items);
  return [...names];
}
