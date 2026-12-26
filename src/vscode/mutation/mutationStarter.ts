import * as path from 'node:path';
import * as vscode from 'vscode';
import type { MutationArchive } from '../../testo/infection/archive';
import { infectionContainer } from '../../testo/infection/container';
import { startMutationRun, type MutationLaunchSpec } from '../../testo/infection/launch';
import type { Mutant, MutationRun } from '../../testo/infection/model';
import { processOfMutationDir } from '../../testo/infection/rerun';
import { rerunMutants, type MutantRerun } from '../../testo/infection/rerunLaunch';
import { containerRefusal, manifestRefusal } from '../../testo/infection/mutationProfile';
import { LiveMutationRuns, mutationStart } from '../../testo/infection/mutationStart';
import type { MutateTarget } from '../../testo/infection/mutateTarget';
import { readInfectionSettings } from '../../testo/infection/settings';
import { recordedRunValues, type TestoProfile } from '../../testo/profiles';
import type { ActivePresetRun } from '../../testo/runPresets/activePreset';
import { PathMapper } from '../../testo/pathMapping';
import { baseEnvironment } from '../../testo/profileRun';
import { readManifestFile, recordOf } from '../../testo/runFolderFiles';
import type { RunManifest } from '../../testo/runManifest';
import type { PhpLocator } from '../phpLocator';
import { runPathsOf } from '../runPaths';
import { readSettings, settingReader, type ProfileValues } from '../settings';
import { NO_PROCESS_NOTICE } from '../../testo/infection/setupNotices';
import type { MutationCommands } from './mutationCommands';
import { showSetupNotice } from './setupNotice';

const WINDOWS_HOST = process.platform === 'win32';

/** The run-time keys a mutation run takes in a folder, or why it must not start there (spec S14, criteria 5, 6). */
export type FolderValues = (folder: vscode.WorkspaceFolder) => { readonly settings?: ProfileValues | undefined; readonly refusal?: string | undefined };

/** Starts mutation testing of the processes of a Testo run and keeps the runs in progress (spec S9, criteria 1, 3–5). */
export class MutationStarter {
  /** The mutation runs and reruns in progress by process: one Infection per process (criterion 5; `KI:TestoMutationService.kt:233`). */
  private readonly live = new LiveMutationRuns<{ readonly dir: string }>();
  /** The named profiles and preset profiles, whose run-time keys a run that recorded one mutates with (spec S11, criterion 23). */
  recordedProfiles: () => readonly TestoProfile[] = () => [];
  /** The preset of a folder's file, while it is found: a built-in run that recorded it mutates with it (spec S14, criterion 12). */
  presetRun: (folder: string, relativePath: string) => ActivePresetRun | undefined = () => undefined;

  constructor(
    private readonly archive: MutationArchive,
    private readonly commands: MutationCommands,
    private readonly phpLocator: PhpLocator,
  ) {}

  /**
   * One mutation run per process of the run in [runFolder]; [afterProfileRun]: it follows a run of the Mutation profile.
   * Without [given], the run-time keys of the named profile the run recorded, while it exists (spec S11, criterion 23).
   * Resolves the refusal it showed for the whole run, if any.
   */
  async start(runFolder: string, afterProfileRun: boolean, given?: FolderValues): Promise<string | undefined> {
    const read = readManifestFile(recordOf(runFolder));
    const manifest = read.kind === 'manifest' ? read.manifest : undefined;
    const values = given ?? this.recordedValues(manifest);
    const refusal = afterProfileRun || manifest === undefined ? undefined : manifestRefusal(manifest);
    if (refusal !== undefined) {
      void vscode.window.showErrorMessage(refusal);
      return refusal;
    }
    const processes = manifest?.processes?.length ?? 0;
    if (processes === 0 && afterProfileRun) {
      // Test Results already says why no process started; this says that nothing was mutated (spec S13, criterion 17).
      void showSetupNotice(NO_PROCESS_NOTICE.severity, NO_PROCESS_NOTICE.text, NO_PROCESS_NOTICE.actions);
      return undefined;
    }
    for (let index = 0; index < Math.max(processes, 1); index++) {
      // Reserved before the first await, so a second start meanwhile sees the process busy (criterion 5).
      const reserved = this.live.reserve(runFolder, index);
      try {
        await this.startProcess(runFolder, manifest, index, afterProfileRun, values, !reserved);
      } catch (error) {
        void vscode.window.showErrorMessage(`Mutation testing: ${error instanceof Error ? error.message : String(error)}`);
      } finally {
        if (reserved) {
          this.live.unreserve(runFolder, index);
        }
      }
    }
    return undefined;
  }

  /** Whether process [index] of [runFolder] has a mutation run or a rerun in progress, or a start under way. */
  isBusy(runFolder: string, index: number): boolean {
    return this.live.busy(runFolder, index);
  }

  /** Called after each change of what is busy (criterion 2: «Mutate <name>» is disabled while its run is busy). */
  set onBusyChange(listener: () => void) {
    this.live.onChange = listener;
  }

  /** «Mutate <name>» (criterion 2): a mutation run of [target]'s process narrowed to its file or folder. */
  async startNarrowed(target: MutateTarget): Promise<string | undefined> {
    const read = readManifestFile(recordOf(target.runFolder));
    const manifest = read.kind === 'manifest' ? read.manifest : undefined;
    const reserved = this.live.reserve(target.runFolder, target.processIndex);
    try {
      return await this.startProcess(target.runFolder, manifest, target.processIndex, false, this.recordedValues(manifest), !reserved, target);
    } finally {
      if (reserved) {
        this.live.unreserve(target.runFolder, target.processIndex);
      }
    }
  }

  /**
   * «Rerun Mutation Testing» (criterion 19): a new mutation run of process [index] of [runFolder] with the settings of
   * now. Resolves the notice it showed instead, if any.
   */
  async restart(runFolder: string, index: number): Promise<string | undefined> {
    const read = readManifestFile(recordOf(runFolder));
    const manifest = read.kind === 'manifest' ? read.manifest : undefined;
    const reserved = this.live.reserve(runFolder, index);
    try {
      return await this.startProcess(runFolder, manifest, index, false, this.recordedValues(manifest), !reserved);
    } finally {
      if (reserved) {
        this.live.unreserve(runFolder, index);
      }
    }
  }

  /** Reruns [targets] of the kept mutation run in [dir] whose live model is [run] (criterion 18); undefined after a notice. */
  async rerun(dir: string, run: MutationRun, targets: readonly Mutant[], onChange: () => void): Promise<StartedRerun | undefined> {
    const at = processOfMutationDir(dir);
    const info = this.archive.load(dir)?.info;
    if (at === undefined || info === undefined) {
      return undefined;
    }
    const read = readManifestFile(recordOf(at.runFolder));
    const manifest = read.kind === 'manifest' ? read.manifest : undefined;
    // The process is busy while the rerun runs, so neither Mutate nor a Mutation profile run starts beside it (#508 review, point 3).
    const reserved = this.live.reserve(at.runFolder, at.processIndex);
    let rerun: MutantRerun | undefined;
    try {
      const ready = await this.prepare(at.runFolder, manifest, at.processIndex, false, this.recordedValues(manifest), !reserved);
      if (ready === undefined || typeof ready === 'string') {
        return undefined;
      }
      rerun = rerunMutants({ ...ready.launch, runFolder: at.runFolder, dir, run, info, targets, onChange });
      this.live.add(at.runFolder, at.processIndex, { dir }, rerun.released);
    } finally {
      if (reserved && rerun === undefined) {
        this.live.unreserve(at.runFolder, at.processIndex);
      }
    }
    return {
      rerun,
      title: info.title,
      ...(info.unconfirmedReason === undefined ? {} : { lingering: info.unconfirmedReason }),
    };
  }

  private recordedValues(manifest: RunManifest | undefined): FolderValues {
    return (folder) => recordedRunValues(manifest ?? {}, folder.uri.fsPath, this.recordedProfiles(), this.presetRun, 'mutation');
  }

  private async startProcess(
    runFolder: string,
    manifest: RunManifest | undefined,
    index: number,
    afterProfileRun: boolean,
    values: FolderValues,
    busy: boolean,
    narrowed?: Pick<MutateTarget, 'filter' | 'title'>,
  ): Promise<string | undefined> {
    const ready = await this.prepare(runFolder, manifest, index, afterProfileRun, values, busy);
    if (ready === undefined || typeof ready === 'string') {
      return ready;
    }
    const title = narrowed?.title ?? ready.manifest.label;
    const filter = narrowed?.filter;
    const launch = startMutationRun({ ...ready.launch, runFolder, processIndex: index, title, ...(filter === undefined ? {} : { filter }) });
    if (launch.kind === 'refused') {
      void vscode.window.showErrorMessage(launch.message);
      return launch.message;
    }
    this.live.add(runFolder, index, launch, launch.finished, launch.released);
    void this.commands.follow(launch, title, ready.toHost);
    return undefined;
  }

  /** What Infection needs to run for process [index] of [runFolder]; the notice it showed when it does not run, undefined when silent. */
  private async prepare(
    runFolder: string,
    manifest: RunManifest | undefined,
    index: number,
    afterProfileRun: boolean,
    values: FolderValues,
    busy: boolean,
  ): Promise<PreparedProcess | string | undefined> {
    const folder = vscode.workspace.workspaceFolders?.find((each) => each.name === manifest?.processes?.[index]?.folder);
    const chosen = folder === undefined ? {} : values(folder);
    const settings = folder === undefined ? undefined : readSettings(folder.uri, chosen.settings);
    const paths = folder === undefined || settings === undefined ? undefined : runPathsOf(folder, settings);
    // Claimed with no await before the decision, so a second start meanwhile sees the folder held (#673).
    const holder = busy || paths === undefined ? undefined : this.live.claimFolder(runFolder, index, paths.cwd);
    const decision = mutationStart({
      manifest,
      runFolder,
      processIndex: index,
      testoExecutable: paths?.executable ?? '',
      cwd: paths?.cwd,
      busy,
      folderBusy: holder !== undefined,
      afterProfileRun,
      ...(chosen.refusal === undefined ? {} : { refusal: chosen.refusal }),
    });
    switch (decision.kind) {
      case 'silent':
        return undefined;
      case 'showLive': {
        const live = this.live.get(runFolder, index);
        if (live !== undefined) {
          await this.commands.showFollowed(live.dir);
        }
        return undefined;
      }
      case 'folderBusy': {
        void vscode.window.showErrorMessage(decision.text);
        const live = holder === undefined ? undefined : this.live.get(holder.runFolder, holder.index);
        if (live !== undefined) {
          await this.commands.showFollowed(live.dir);
        }
        return decision.text;
      }
      case 'notice': {
        const row = manifest === undefined ? undefined : { id: path.basename(runFolder), path: runFolder, manifest };
        void showSetupNotice(decision.severity, decision.text, decision.actions, {}, row);
        return decision.text;
      }
    }
    if (folder === undefined || settings === undefined || manifest === undefined) {
      return undefined;
    }
    const refusal = containerRefusal(manifest.processes?.[index], settings.commandPrefix);
    if (refusal !== undefined) {
      void vscode.window.showErrorMessage(refusal);
      return refusal;
    }
    const prefix = settings.commandPrefix;
    const container = infectionContainer({
      prefix,
      php: await this.phpLocator.binaryOf(folder, settings),
      phpOptions: settings.phpOptions,
      executable: decision.infection,
      mapper: new PathMapper(settings.pathMappings.mappings, WINDOWS_HOST),
      cwd: decision.cwd,
      runId: path.basename(runFolder),
      processIndex: index,
      variables: settings.env,
    });
    const setting = settingReader(folder.uri, chosen.settings);
    return {
      manifest,
      toHost: (interpreterPath) => container.toHost(interpreterPath),
      launch: {
        archive: this.archive,
        reports: decision.reports,
        command: (args, startedAt) => container.command(args, startedAt),
        cwd: decision.cwd,
        ...(prefix.length > 0 || Object.keys(settings.env).length === 0 ? {} : { environment: baseEnvironment(process.env, settings.env, WINDOWS_HOST) }),
        settings: readInfectionSettings((key) => setting(`infection.${key}`)),
        toInterpreter: (hostPath) => container.toInterpreter(hostPath),
        toHost: (interpreterPath) => container.toHost(interpreterPath),
        ...(container.staging === undefined ? {} : { staging: container.staging }),
        ...(container.stop === undefined ? {} : { stop: container.stop }),
      },
    };
  }
}

/** A process ready for Infection: what a mutation run and a rerun of it share. */
interface PreparedProcess {
  readonly manifest: RunManifest;
  readonly toHost: (interpreterPath: string) => string | undefined;
  readonly launch: Omit<MutationLaunchSpec, 'runFolder' | 'processIndex' | 'title'>;
}

/** A rerun [MutationStarter.rerun] started, with its run's title and why an earlier Infection process may still run. */
export interface StartedRerun {
  readonly rerun: MutantRerun;
  readonly title: string;
  readonly lingering?: string;
}
