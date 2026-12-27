import { homedir } from 'node:os';
import * as path from 'node:path';
import * as vscode from 'vscode';
import { debounce } from '../coalesce';
import { normalizePath } from '../testo/locationHint';
import { PROFILE_KINDS, profileLabel, type ProfileKind, type TestoProfile } from '../testo/profiles';
import { activePreset, activeWithFiles, foreignTestsNotice, readActivePresets, recordedPreset, withActivePreset, type ActivePresetRun } from '../testo/runPresets/activePreset';
import { foreignItems, holdsPreset, LatestReads, profileChanges, profileKey, readPresetFolder, skippedPresetPath, WarnedOnce, type ReadPreset } from '../testo/runPresets/presetFiles';
import { presetLabels, presetProfile, presetRunRefusal, readInterpreters, type FoundPreset, type Interpreters } from '../testo/runPresets/presetProfile';
import type { PresetOf, TestRunner } from './testRunner';
import type { TestTree } from './testTree';

const VS_CODE_KIND: Readonly<Record<ProfileKind, vscode.TestRunProfileKind>> = {
  run: vscode.TestRunProfileKind.Run,
  debug: vscode.TestRunProfileKind.Debug,
  coverage: vscode.TestRunProfileKind.Coverage,
  mutation: vscode.TestRunProfileKind.Coverage,
};

/** The `workspaceState` key of the active preset of each folder (spec S14, criterion 11). */
const ACTIVE_KEY = 'testo.activePresets';

/** How long a folder's preset files settle after a change before they are read again, so a file is read once it is written. */
const SETTLE_MS = 150;

/**
 * The `.run.xml` presets of the workspace folders (spec S14, criteria 1–8, 11): found once per folder and again on a
 * change of a `*.run.xml` file, each a test run profile in every kind, and the active preset of each folder.
 */
export class RunPresets implements vscode.Disposable {
  private readonly read = new Map<string, readonly ReadPreset[]>();
  /** The preset files found in each folder, read or not: a preset goes «Default» only once its file is gone (criterion 11). */
  private readonly found = new Map<string, readonly string[]>();
  private presets: readonly FoundPreset[] = [];
  private readonly created = new Map<string, vscode.TestRunProfile>();
  private readonly current = new Map<string, FoundPreset>();
  private readonly warned = new WarnedOnce();
  private readonly reads = new LatestReads();
  /** A settled read, one for many changes in a row, of each folder after a change of its files (criterion 1). */
  private readonly changeReads = new Map<string, () => void>();
  private readonly changed = new vscode.EventEmitter<void>();
  /** Fires when the presets were read again or the active preset of a folder changed (criteria 1, 11). */
  readonly onDidChange = this.changed.event;
  private readonly subscriptions: vscode.Disposable[] = [];

  constructor(
    private readonly controller: vscode.TestController,
    private readonly runner: TestRunner,
    private readonly tree: TestTree,
    private readonly state: vscode.Memento,
    /** The names of `testo.profiles`, which a preset label must not take (criterion 7). */
    private readonly namedProfiles: () => readonly string[],
  ) {}

  /** The presets of every folder, labelled. */
  get list(): readonly FoundPreset[] {
    return this.presets;
  }

  /** The presets as the named profiles they run as, for «Run with Configuration…» (criterion 7). */
  profiles(): TestoProfile[] {
    return this.presets.map((preset) => presetProfile(preset, interpretersOf(preset.folder)));
  }

  /** The test run profile of the preset labelled [label] for [kind]. */
  find(label: string, kind: ProfileKind): vscode.TestRunProfile | undefined {
    return this.created.get(profileKey(label, kind));
  }

  /** Finds the presets of every folder and watches `*.run.xml` files. */
  async start(): Promise<void> {
    const watcher = vscode.workspace.createFileSystemWatcher('**/*.run.xml');
    const changed = (uri: vscode.Uri): void => {
      const folder = vscode.workspace.getWorkspaceFolder(uri);
      if (folder !== undefined) {
        this.changeRead(folder.uri.fsPath)();
      }
    };
    // A deleted folder reports only itself, never the `*.run.xml` files it held; on Linux a new folder also reports only
    // itself, not the files written into it at once, so it is searched after it settles.
    const folders = vscode.workspace.createFileSystemWatcher('**', false, true, false);
    const deleted = (uri: vscode.Uri): void => {
      if (holdsPreset(uri.fsPath, this.presets)) {
        changed(uri);
      }
    };
    const created = async (uri: vscode.Uri): Promise<void> => {
      // composer install creates thousands of files under vendor/: no preset is read there, so no stat (#646).
      const folder = vscode.workspace.getWorkspaceFolder(uri);
      if (folder === undefined || skippedPresetPath(path.relative(folder.uri.fsPath, uri.fsPath))) {
        return;
      }
      const stat = await Promise.resolve(vscode.workspace.fs.stat(uri)).catch(() => undefined);
      if (stat !== undefined && (stat.type & vscode.FileType.Directory) !== 0) {
        changed(uri);
      }
    };
    this.subscriptions.push(
      watcher,
      watcher.onDidCreate(changed),
      watcher.onDidChange(changed),
      watcher.onDidDelete(changed),
      folders,
      folders.onDidDelete(deleted),
      folders.onDidCreate((uri) => void created(uri)),
      vscode.workspace.onDidChangeWorkspaceFolders(() => void this.refreshAll()),
    );
    await this.refreshAll();
  }

  /** Reads the presets of every folder again. */
  async refreshAll(): Promise<void> {
    const folders = vscode.workspace.workspaceFolders ?? [];
    const open = new Set(folders.map((folder) => folder.uri.fsPath));
    for (const folder of [...this.read.keys()].filter((each) => !open.has(each))) {
      this.read.delete(folder);
      this.found.delete(folder);
    }
    await Promise.all(folders.map((folder) => this.reads.settled(folder.uri.fsPath, this.readFolder(folder))));
    this.apply();
  }

  /** The settled read of the folder at [path] after a change, one for many changes in a row. */
  private changeRead(path: string): () => void {
    let read = this.changeReads.get(path);
    if (read === undefined) {
      // Settled: a write still going keeps putting the read off (#646).
      read = debounce(() => {
        const folder = vscode.workspace.workspaceFolders?.find((each) => each.uri.fsPath === path);
        if (folder !== undefined) {
          void this.refreshFolder(folder);
        }
      }, SETTLE_MS);
      this.changeReads.set(path, read);
    }
    return read;
  }

  /** Reads the presets of [folder] again; resolves once they are read as they are now, also when a watcher's read overtook this one (#788). */
  async refreshFolder(folder: vscode.WorkspaceFolder): Promise<void> {
    await this.reads.settled(folder.uri.fsPath, this.readFolder(folder));
    this.apply();
  }

  /** Labels the presets again, as a change of `testo.profiles` may ask (criterion 7). */
  relabel(): void {
    this.apply();
  }

  /** The active preset of [folder] as a run takes it; undefined while «Default» is active (criteria 11, 12). */
  active(folder: vscode.WorkspaceFolder): ActivePresetRun | undefined {
    const preset = this.activeOf(folder);
    return preset === undefined ? undefined : runOf(preset);
  }

  /** The preset of [relativePath] in the folder at [folder] as a run takes it, while its file is found (criterion 12). */
  presetRun(folder: string, relativePath: string): ActivePresetRun | undefined {
    const preset = recordedPreset({ [folder]: relativePath }, folder, this.presets);
    return preset === undefined ? undefined : runOf(preset);
  }

  /**
   * The preset of each folder as a repeat of a run that [recorded] presets takes it: the recorded one while its file is
   * found, else the folder's active preset (criteria 12, 12a).
   */
  presetOf(recorded: Readonly<Record<string, string>>): PresetOf {
    return (folder) => {
      const preset = recordedPreset(recorded, folder.uri.fsPath, this.presets);
      return preset === undefined ? this.active(folder) : runOf(preset);
    };
  }

  /** The built-in profile of [kind] run with the presets a run [recorded] (criteria 12, 12a). */
  builtInRunner(recorded: Readonly<Record<string, string>>, kind: ProfileKind): (request: vscode.TestRunRequest, token: vscode.CancellationToken) => Promise<void> {
    const presetOf = this.presetOf(recorded);
    return (request, token) => this.runner[kind](request, token, undefined, presetOf);
  }

  /** The active preset of [folder]; undefined is «Default», also once the preset's file is gone (criterion 11). */
  activeOf(folder: vscode.WorkspaceFolder): FoundPreset | undefined {
    const stored = readActivePresets(this.state.get<unknown>(ACTIVE_KEY))[folder.uri.fsPath];
    return activePreset(stored, this.presets.filter((preset) => preset.folder === folder.uri.fsPath));
  }

  /** The file of [folder]'s active preset as stored, also while its preset is missing from the list for a moment. */
  activeFileOf(folder: vscode.WorkspaceFolder): string | undefined {
    return readActivePresets(this.state.get<unknown>(ACTIVE_KEY))[folder.uri.fsPath];
  }

  /** Makes the preset of [relativePath] in [folder] active; undefined makes «Default» active (criterion 11). */
  async setActive(folder: vscode.WorkspaceFolder, relativePath: string | undefined): Promise<void> {
    await this.state.update(ACTIVE_KEY, withActivePreset(readActivePresets(this.state.get<unknown>(ACTIVE_KEY)), folder.uri.fsPath, relativePath));
    this.changed.fire();
  }

  /**
   * Reads the presets of [folder]; a folder that cannot be searched keeps the presets read before, and a read that a later
   * one overtook keeps what the later one read.
   */
  private async readFolder(folder: vscode.WorkspaceFolder): Promise<void> {
    const read = this.reads.start(folder.uri.fsPath);
    let files: vscode.Uri[];
    try {
      files = await vscode.workspace.findFiles(new vscode.RelativePattern(folder, '**/*.run.xml'));
    } catch (error) {
      void vscode.window.showWarningMessage(`Testo: the run presets of ${folder.name} could not be read: ${error instanceof Error ? error.message : String(error)}`);
      return;
    }
    const context = { folder: folder.uri.fsPath, home: homedir() };
    const texts: { readonly relativePath: string; readonly text: string | undefined }[] = [];
    for (const file of files.sort((a, b) => a.fsPath.localeCompare(b.fsPath))) {
      const relativePath = normalizePath(path.relative(folder.uri.fsPath, file.fsPath));
      if (!skippedPresetPath(relativePath)) {
        texts.push({ relativePath, text: await Promise.resolve(vscode.workspace.fs.readFile(file)).then((bytes) => new TextDecoder().decode(bytes), () => undefined) });
      }
    }
    const { presets, warnings, found } = readPresetFolder(texts, context);
    if (!this.reads.isLatest(folder.uri.fsPath, read)) {
      return;
    }
    for (const { relativePath, text, warning } of warnings) {
      if (this.warned.first(path.join(folder.uri.fsPath, relativePath), text)) {
        void vscode.window.showWarningMessage(warning);
      }
    }
    this.read.set(folder.uri.fsPath, presets);
    this.found.set(folder.uri.fsPath, found);
  }

  /** Labels the read presets and brings the test run profiles in step with them. */
  private apply(): void {
    const folders = vscode.workspace.workspaceFolders ?? [];
    const read = folders.flatMap((folder) => this.read.get(folder.uri.fsPath) ?? []);
    const nameOf = (folder: string): string => folders.find((each) => each.uri.fsPath === folder)?.name ?? path.basename(folder);
    const labels = presetLabels(
      read.map((preset) => ({ ...preset, folderName: nameOf(preset.folder) })),
      this.namedProfiles(),
      folders.length > 1,
    );
    this.presets = read.map((preset, index) => ({ ...preset, label: labels[index] ?? preset.name }));
    // A gone file makes «Default» active, so the file coming back does not bring its preset back (criterion 11).
    const stored = readActivePresets(this.state.get<unknown>(ACTIVE_KEY));
    const files = new Map(folders.flatMap((folder) => {
      const found = this.found.get(folder.uri.fsPath);
      return found === undefined ? [] : [[folder.uri.fsPath, found] as const];
    }));
    const kept = activeWithFiles(stored, files);
    if (kept !== stored) {
      void this.state.update(ACTIVE_KEY, kept);
    }
    const { stale, added } = profileChanges(this.created.keys(), this.presets.map((preset) => preset.label), PROFILE_KINDS);
    for (const key of stale) {
      this.created.get(key)?.dispose();
      this.created.delete(key);
      this.current.delete(key);
    }
    for (const { key, label, kind } of added) {
      this.created.set(key, this.create(key, label, kind));
    }
    for (const preset of this.presets) {
      for (const kind of PROFILE_KINDS) {
        this.current.set(profileKey(preset.label, kind), preset);
      }
    }
    this.changed.fire();
  }

  private create(key: string, label: string, kind: ProfileKind): vscode.TestRunProfile {
    const handler = async (request: vscode.TestRunRequest, token: vscode.CancellationToken): Promise<void> => {
      const preset = this.current.get(key);
      if (preset !== undefined) {
        await this.runPreset(preset, kind, request, token);
      }
    };
    const created = this.controller.createRunProfile(profileLabel(label, kind), VS_CODE_KIND[kind], handler, false);
    if (kind === 'coverage' || kind === 'mutation') {
      created.loadDetailedCoverage = (_run, coverage) => Promise.resolve(this.runner.coverageStore.details(coverage));
      created.loadDetailedCoverageForTest = (_run, coverage, test) => Promise.resolve(this.runner.coverageStore.detailsForTest(coverage, test));
    }
    return created;
  }

  /** Runs [request] with [preset] in [kind]: stopped before it starts as criteria 5 and 6 say, its folder only (criterion 8). */
  private async runPreset(preset: FoundPreset, kind: ProfileKind, request: vscode.TestRunRequest, token: vscode.CancellationToken): Promise<void> {
    const interpreters = interpretersOf(preset.folder);
    const refusal = presetRunRefusal(preset, kind, interpreters);
    if (refusal !== undefined) {
      void vscode.window.showErrorMessage(refusal);
      return;
    }
    const folder = vscode.workspace.workspaceFolders?.find((each) => each.uri.fsPath === preset.folder);
    if (folder === undefined) {
      return;
    }
    const profile = presetProfile(preset, interpreters);
    const restricted = this.inFolder(request, folder, preset.label);
    if (restricted === undefined) {
      return;
    }
    // The run records the preset's file too, so its Mutate keeps the preset under a new label (#646).
    const recorded: PresetOf = (each) => (each.uri.fsPath === preset.folder ? runOf(preset) : undefined);
    switch (kind) {
      case 'debug':
        return this.runner.debug(restricted, token, profile, recorded);
      case 'coverage':
        return this.runner.coverage(restricted, token, profile, recorded);
      case 'mutation':
        return this.runner.mutation(restricted, token, profile, recorded);
      default:
        return this.runner.run(restricted, token, profile, recorded);
    }
  }

  /**
   * [request] without the items of other folders than [folder], told with the count of their tests (criterion 8);
   * undefined when none is left to run.
   */
  private inFolder(request: vscode.TestRunRequest, folder: vscode.WorkspaceFolder, label: string): vscode.TestRunRequest | undefined {
    const root = normalizePath(folder.uri.fsPath).replace(/\/$/, '');
    const inside = (item: vscode.TestItem): boolean => {
      const file = this.tree.locationOf(item)?.path;
      return file !== undefined && normalizePath(file).startsWith(`${root}/`);
    };
    const items = request.include ?? this.tree.roots();
    const { kept, foreignTests } = foreignItems(items, inside, (item) => this.tree.childrenOf(item));
    if (foreignTests === 0) {
      return request;
    }
    void vscode.window.showWarningMessage(foreignTestsNotice(label, folder.name, foreignTests));
    return kept.length === 0 ? undefined : new vscode.TestRunRequest(kept, request.exclude, request.profile);
  }

  dispose(): void {
    for (const profile of this.created.values()) {
      profile.dispose();
    }
    this.created.clear();
    for (const subscription of this.subscriptions) {
      subscription.dispose();
    }
    this.changed.dispose();
  }
}

/** `testo.phpInterpreters` of [folder] (spec S14, Q3). */
function interpretersOf(folder: string): Interpreters {
  return readInterpreters(vscode.workspace.getConfiguration('testo', vscode.Uri.file(folder)).get<unknown>('phpInterpreters'));
}

/** [preset] as an active preset's run takes it. */
function runOf(preset: FoundPreset): ActivePresetRun {
  const interpreters = interpretersOf(preset.folder);
  return { profile: presetProfile(preset, interpreters), relativePath: preset.relativePath, refusal: (kind) => presetRunRefusal(preset, kind, interpreters) };
}
