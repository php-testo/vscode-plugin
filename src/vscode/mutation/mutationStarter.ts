import * as path from 'node:path';
import * as vscode from 'vscode';
import type { MutationArchive } from '../../testo/infection/archive';
import { infectionContainer } from '../../testo/infection/container';
import { startMutationRun } from '../../testo/infection/launch';
import { LiveMutationRuns, mutationStart } from '../../testo/infection/mutationStart';
import { readInfectionSettings } from '../../testo/infection/settings';
import { PathMapper } from '../../testo/pathMapping';
import { baseEnvironment } from '../../testo/profileRun';
import { readManifestFile, recordOf } from '../../testo/runFolderFiles';
import type { RunManifest } from '../../testo/runManifest';
import type { PhpLocator } from '../phpLocator';
import { runPathsOf } from '../runPaths';
import { readSettings } from '../settings';
import type { MutationCommands, StartedMutationRun } from './mutationCommands';

const WINDOWS_HOST = process.platform === 'win32';

/** Starts mutation testing of the processes of a Testo run and keeps the runs in progress (spec S9, criteria 1, 3–5). */
export class MutationStarter {
  private readonly live = new LiveMutationRuns<StartedMutationRun>();

  constructor(
    private readonly archive: MutationArchive,
    private readonly commands: MutationCommands,
    private readonly phpLocator: PhpLocator,
  ) {}

  /** One mutation run per process of the run in [runFolder]; [afterProfileRun]: it follows a run of the Mutation profile. */
  async start(runFolder: string, afterProfileRun: boolean): Promise<void> {
    const read = readManifestFile(recordOf(runFolder));
    const manifest = read.kind === 'manifest' ? read.manifest : undefined;
    const count = Math.max(manifest?.processes?.length ?? 0, 1);
    for (let index = 0; index < count; index++) {
      await this.startProcess(runFolder, manifest, index, afterProfileRun);
    }
  }

  private async startProcess(runFolder: string, manifest: RunManifest | undefined, index: number, afterProfileRun: boolean): Promise<void> {
    const folder = vscode.workspace.workspaceFolders?.find((each) => each.name === manifest?.processes?.[index]?.folder);
    const settings = folder === undefined ? undefined : readSettings(folder.uri);
    const decision = mutationStart({
      manifest,
      runFolder,
      processIndex: index,
      testoExecutable: folder === undefined || settings === undefined ? '' : runPathsOf(folder, settings).executable,
      busy: this.live.get(runFolder, index) !== undefined,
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
    const infection = vscode.workspace.getConfiguration('testo.infection', folder.uri);
    const launch = startMutationRun({
      archive: this.archive,
      runFolder,
      processIndex: index,
      title: manifest.label,
      reports: decision.reports,
      command: (args, startedAt) => container.command(args, startedAt),
      cwd: decision.cwd,
      ...(prefix.length > 0 || Object.keys(settings.env).length === 0 ? {} : { environment: baseEnvironment(process.env, settings.env, WINDOWS_HOST) }),
      settings: readInfectionSettings((key) => infection.get(key)),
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
