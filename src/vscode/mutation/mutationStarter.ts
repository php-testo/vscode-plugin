import * as path from 'node:path';
import * as vscode from 'vscode';
import type { MutationArchive } from '../../testo/infection/archive';
import { infectionContainer } from '../../testo/infection/container';
import { startMutationRun } from '../../testo/infection/launch';
import { containerRefusal, manifestRefusal } from '../../testo/infection/mutationProfile';
import { LiveMutationRuns, mutationStart } from '../../testo/infection/mutationStart';
import { readInfectionSettings } from '../../testo/infection/settings';
import { recordedProfile, type TestoProfile } from '../../testo/profiles';
import { PathMapper } from '../../testo/pathMapping';
import { baseEnvironment } from '../../testo/profileRun';
import { readManifestFile, recordOf } from '../../testo/runFolderFiles';
import type { RunManifest } from '../../testo/runManifest';
import type { PhpLocator } from '../phpLocator';
import { runPathsOf } from '../runPaths';
import { readSettings, settingReader, type ProfileValues } from '../settings';
import type { MutationCommands, StartedMutationRun } from './mutationCommands';

const WINDOWS_HOST = process.platform === 'win32';

/** Starts mutation testing of the processes of a Testo run and keeps the runs in progress (spec S9, criteria 1, 3–5). */
export class MutationStarter {
  private readonly live = new LiveMutationRuns<StartedMutationRun>();
  /** The named profiles, whose run-time keys a run that recorded one mutates with (spec S11, criterion 23). */
  namedProfiles: () => readonly TestoProfile[] = () => [];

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
  async start(runFolder: string, afterProfileRun: boolean, given?: ProfileValues): Promise<string | undefined> {
    const read = readManifestFile(recordOf(runFolder));
    const manifest = read.kind === 'manifest' ? read.manifest : undefined;
    const values = given ?? recordedProfile(manifest?.profileName, this.namedProfiles())?.settings;
    const refusal = afterProfileRun || manifest === undefined ? undefined : manifestRefusal(manifest);
    if (refusal !== undefined) {
      void vscode.window.showErrorMessage(refusal);
      return refusal;
    }
    const processes = manifest?.processes?.length ?? 0;
    if (processes === 0 && afterProfileRun) {
      // The profile run already said why it started no process.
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

  private async startProcess(
    runFolder: string,
    manifest: RunManifest | undefined,
    index: number,
    afterProfileRun: boolean,
    values: ProfileValues | undefined,
    busy: boolean,
  ): Promise<void> {
    const folder = vscode.workspace.workspaceFolders?.find((each) => each.name === manifest?.processes?.[index]?.folder);
    const settings = folder === undefined ? undefined : readSettings(folder.uri, values);
    const paths = folder === undefined || settings === undefined ? undefined : runPathsOf(folder, settings);
    const decision = mutationStart({
      manifest,
      runFolder,
      processIndex: index,
      testoExecutable: paths?.executable ?? '',
      cwd: paths?.cwd,
      busy,
      afterProfileRun,
    });
    switch (decision.kind) {
      case 'silent':
        return;
      case 'showLive': {
        const live = this.live.get(runFolder, index);
        if (live !== undefined) {
          await this.commands.showFollowed(live.dir);
        }
        return;
      }
      case 'notice':
        void (decision.severity === 'error' ? vscode.window.showErrorMessage(decision.text) : vscode.window.showInformationMessage(decision.text));
        return;
    }
    if (folder === undefined || settings === undefined || manifest === undefined) {
      return;
    }
    const refusal = containerRefusal(manifest.processes?.[index], settings.commandPrefix);
    if (refusal !== undefined) {
      void vscode.window.showErrorMessage(refusal);
      return;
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
    const setting = settingReader(folder.uri, values);
    const launch = startMutationRun({
      archive: this.archive,
      runFolder,
      processIndex: index,
      title: manifest.label,
      reports: decision.reports,
      command: (args, startedAt) => container.command(args, startedAt),
      cwd: decision.cwd,
      ...(prefix.length > 0 || Object.keys(settings.env).length === 0 ? {} : { environment: baseEnvironment(process.env, settings.env, WINDOWS_HOST) }),
      settings: readInfectionSettings((key) => setting(`infection.${key}`)),
      toInterpreter: (hostPath) => container.toInterpreter(hostPath),
      toHost: (interpreterPath) => container.toHost(interpreterPath),
      ...(container.staging === undefined ? {} : { staging: container.staging }),
      ...(container.stop === undefined ? {} : { stop: container.stop }),
    });
    if (launch.kind === 'refused') {
      void vscode.window.showErrorMessage(launch.message);
      return;
    }
    this.live.add(runFolder, index, launch, launch.finished);
    void this.commands.follow(launch, manifest.label, (interpreterPath) => container.toHost(interpreterPath));
  }
}
