import { randomUUID } from 'node:crypto';
import * as vscode from 'vscode';
import { mutationCoverageSettings, planRefusal } from '../testo/infection/mutationProfile';
import { baseEnvironment } from '../testo/profileRun';
import type { ProfileKind, TestoProfile } from '../testo/profiles';
import { folderFiltersApply, presetProfiles, wholeFolderRun, type ActivePresetRun } from '../testo/runPresets/activePreset';
import { jobRefusal } from '../testo/containerCommand';
import { debugSessionConfiguration } from '../testo/debugLaunch';
import { DebugRunLock, eitherStop, runDebug, StartedTests, type DebugRunEnd, type StopToken } from '../testo/debugRun';
import { scopeTitle, type RunScope } from '../testo/runScope';
import { nodeStagingFs, RunStaging } from '../testo/staging';
import { checkXdebug } from '../testo/xdebugCheck';
import { copyOutcomes, reportAbstract } from './abstractOutcomes';
import type { ReportService } from './reports';
import { CoverageJob, CoverageStore } from './coverage';
import { FolderRunner } from './folderRun';
import { PhpLocator } from './phpLocator';
import { EXTENSION_VERSION, jobProfile, listening, profileFor, profileOf, testoVersion, type RunJob } from './runJob';
import { RunRequests } from './runRequest';
import { silentObserver, type RunObserver } from '../testo/runObserver';
import { phpDebugInstalled, showDebugError, startDebugSession } from './debugSession';
import { readDebugPort, readSettings, type ProfileValues } from './settings';
import type { TestTree } from './testTree';

const WINDOWS_HOST = process.platform === 'win32';

/** The active preset of a folder as a run takes it; a repeat of a preset run gives that preset in place of the active one. */
export type PresetOf = (folder: vscode.WorkspaceFolder) => ActivePresetRun | undefined;

/** Runs Testo for a Test Explorer request and reports what it says back onto the tree. */
export class TestRunner {
  private readonly folders: FolderRunner;
  private readonly requests: RunRequests;
  /** The coverage of the runs of the Coverage profile, for VS Code's detailed coverage. */
  readonly coverageStore = new CoverageStore();

  /** The run-time keys of the named profile of the latest run that began; the panel maps its paths with them. */
  shownProfile: ProfileValues | undefined;

  /** Hears of the run folder of each ended run of the Mutation profile, and of its named profile's run-time keys. */
  mutationRunEnded: ((runFolder: string, valuesOf: (folder: vscode.WorkspaceFolder) => ProfileValues | undefined) => void) | undefined;

  /** The active preset of a folder, which its runs with a built-in profile use (spec S14, criterion 12). */
  activePreset: PresetOf | undefined;

  constructor(
    private readonly controller: vscode.TestController,
    private readonly tree: TestTree,
    private readonly observer: RunObserver = silentObserver,
    private readonly reports?: ReportService,
    /** Lets one debug run in at a time; given only by tests. */
    private readonly debugLock: DebugRunLock = new DebugRunLock(),
    private readonly phpLocator: PhpLocator = new PhpLocator(),
  ) {
    this.folders = new FolderRunner(tree, phpLocator);
    this.requests = new RunRequests(tree);
  }

  /** Runs [request]; under a named [profile], with its filter and run-time keys (spec S11, criterion 7). */
  async run(request: vscode.TestRunRequest, token: vscode.CancellationToken, profile?: TestoProfile, presetOf?: PresetOf): Promise<void> {
    await this.runKind(this.startJob(request, 'run', undefined, undefined, profile, undefined, presetOf), 'run', token);
  }

  /**
   * Runs [scope] from a CodeLens in one Testo process of [folder], under a test run of its own (spec S2, 29–31), in
   * [kind] as a run of tests in that kind runs (spec S21, criteria 1, 3, 5).
   */
  async runScope(folder: vscode.WorkspaceFolder, scope: RunScope, presetOf?: PresetOf, kind: ProfileKind = 'run'): Promise<void> {
    const port = kind === 'debug' ? readDebugPort() : undefined;
    const job: RunJob = {
      ...this.startJob(new vscode.TestRunRequest(), kind, port, scopeTitle(scope), undefined, folder, presetOf),
      scope,
      ...(kind === 'mutation' ? { mutation: true } : {}),
    };
    await this.runKind(job, kind, job.run.token);
  }

  /** Runs [job] as a job of [kind], refused before any process when it must not start (spec S21, criterion 5). */
  private async runKind(job: RunJob, kind: ProfileKind, token: vscode.CancellationToken): Promise<void> {
    if (this.refused(job, jobRefusal(kind, job.refusal, kind === 'debug' ? this.prefixesOf(job) : []))) {
      return;
    }
    switch (kind) {
      case 'run':
        await this.runJob(job, token);
        return;
      case 'coverage':
        await this.coverageJob(job, token);
        return;
      case 'mutation':
        await this.mutationJob(job, token);
        return;
      case 'debug':
        await this.debugJob(job, token);
        return;
    }
  }

  private async runJob(job: RunJob, token: vscode.CancellationToken): Promise<void> {
    const stop = eitherStop(token, job.run.token);
    this.begin(job);
    try {
      await this.runFolders(job, stop);
    } finally {
      this.endJob(job, stop.isCancellationRequested);
    }
  }

  /** Runs a request with coverage and adds the coverage of Testo's reports to the run (spec S6). */
  async coverage(request: vscode.TestRunRequest, token: vscode.CancellationToken, profile?: TestoProfile, presetOf?: PresetOf): Promise<void> {
    await this.runKind(this.startJob(request, 'coverage', undefined, undefined, profile, undefined, presetOf), 'coverage', token);
  }

  /**
   * Runs [request] as a coverage run that writes the reports Infection reads, refused before any process when a folder
   * would get more than one; once it ended, [mutationRunEnded] hears of its run folder (spec S9, criterion 1).
   */
  async mutation(request: vscode.TestRunRequest, token: vscode.CancellationToken, profile?: TestoProfile, presetOf?: PresetOf): Promise<void> {
    await this.runKind({ ...this.startJob(request, 'mutation', undefined, undefined, profile, undefined, presetOf), mutation: true }, 'mutation', token);
  }

  /** The coverage run of [job] for Infection, refused when a folder would get more than one process; then Infection. */
  private async mutationJob(job: RunJob, token: vscode.CancellationToken): Promise<void> {
    const counts = [...job.byFolder].map(([folder, targets]) => this.folders.planOf(job, folder, targets).profiled.processes.length);
    if (this.refused(job, planRefusal(counts))) {
      return;
    }
    await this.coverageJob(job, token);
    const folder = job.reports?.path;
    if (folder !== undefined) {
      this.mutationRunEnded?.(folder, (each) => profileFor(job, each)?.settings);
    }
  }

  private async coverageJob(job: RunJob, token: vscode.CancellationToken): Promise<void> {
    const adjust = job.mutation ? mutationCoverageSettings : undefined;
    job.coverage = new CoverageJob(job.run, this.coverageStore, job.observer, Date.now(), this.tree, (folder) => profileFor(job, folder)?.settings, adjust);
    const stop = eitherStop(token, job.run.token);
    this.begin(job);
    try {
      await this.runFolders(job, stop);
      await job.coverage.finish(stop);
    } finally {
      this.endJob(job, stop.isCancellationRequested);
    }
  }

  /** The `testo.commandPrefix` of each folder of [job]. */
  private prefixesOf(job: RunJob): (readonly string[])[] {
    return [...job.byFolder.keys()].map((folder) => readSettings(folder.uri, profileFor(job, folder)?.settings).commandPrefix);
  }

  /** Ends [job] before it starts any process when [refusal] says why it must not run (S10 criterion 22). */
  private refused(job: RunJob, refusal: string | undefined): boolean {
    if (refusal === undefined) {
      return false;
    }
    job.run.appendOutput(`${refusal}\r\n`);
    void vscode.window.showErrorMessage(refusal);
    this.endJob(job, true);
    return true;
  }

  /** Runs a request under one PHP Debug session that Xdebug in every Testo process connects to. */
  async debug(request: vscode.TestRunRequest, token: vscode.CancellationToken, profile?: TestoProfile, presetOf?: PresetOf): Promise<void> {
    await this.runKind(this.startJob(request, 'debug', readDebugPort(), undefined, profile, undefined, presetOf), 'debug', token);
  }

  private async debugJob(job: RunJob, token: vscode.CancellationToken): Promise<void> {
    const port = job.debugPort ?? readDebugPort();
    let end: DebugRunEnd = 'cancelled';
    try {
      end = await runDebug({
        cancel: eitherStop(token, job.run.token),
        lock: this.debugLock,
        // A run refused as busy must not reset the views or the reports of the debug run in progress.
        begin: () => {
          this.begin(job);
        },
        port,
        interpreters: await Promise.all(
          [...job.byFolder.keys()].map(async (folder) => {
            const settings = readSettings(folder.uri, profileFor(job, folder)?.settings);
            return { php: await this.phpLocator.binaryOf(folder, settings), phpOptions: settings.phpOptions, env: settings.env };
          }),
        ),
        phpDebugInstalled,
        checkXdebug: (target) =>
          checkXdebug(target.php, target.phpOptions, Object.keys(target.env).length === 0 ? undefined : baseEnvironment(process.env, target.env, WINDOWS_HOST)),
        showError: (message, offersPhpDebug) => {
          job.run.appendOutput(`${message}\r\n`);
          showDebugError(message, offersPhpDebug);
        },
        startSession: () => startDebugSession(debugSessionConfiguration(randomUUID(), port), job.run),
        runProcesses: (stop) => this.runFolders(job, stop),
        markStopped: (message) => {
          for (const item of job.started.pending()) {
            job.run.errored(item, new vscode.TestMessage(message));
            job.copies.record(item.id, 'errored');
          }
        },
      });
    } finally {
      this.endJob(job, end !== 'finished');
    }
  }

  /**
   * A new job of [kind] for [request], or for a CodeLens run of [scopeFolder]; without a named [profile], each folder
   * with an active preset runs under it, refused when the preset cannot run [kind] (spec S14, criteria 5, 6, 12, 12a).
   */
  private startJob(
    request: vscode.TestRunRequest,
    kind: ProfileKind,
    debugPort: number | undefined,
    name?: string,
    profile?: TestoProfile,
    scopeFolder?: vscode.WorkspaceFolder,
    presetOf?: PresetOf,
  ): RunJob {
    const items = this.requests.itemsToRun(request);
    const byFolder = scopeFolder === undefined ? this.requests.targetsByFolder(items) : new Map([[scopeFolder, undefined]]);
    // A named profile's run records the preset only when it is a preset's own profile, which passes its [presetOf].
    const of = presetOf ?? (profile === undefined ? this.activePreset : undefined);
    const presets = of === undefined ? undefined : presetProfiles(byFolder.keys(), kind, wholeFolderRun(request, scopeFolder !== undefined), of, profile !== undefined);
    return {
      request,
      run: this.controller.createTestRun(request, name),
      byFolder,
      ...(presets === undefined || presets.profiles.size === 0 ? {} : { folderProfiles: presets.profiles }),
      ...(presets === undefined || presets.files.size === 0 ? {} : { presetFiles: presets.files }),
      ...(presets?.refusal === undefined ? {} : { refusal: presets.refusal }),
      ...(folderFiltersApply(request, scopeFolder !== undefined, profile !== undefined) ? { folderFilters: true as const } : {}),
      started: new StartedTests(),
      copies: copyOutcomes(this.tree, items ?? this.tree.roots()),
      processes: { next: 0 },
      reports: undefined,
      ...listening(this.observer),
      began: false,
      staging: new RunStaging(String(Date.now()), nodeStagingFs),
      ...(debugPort === undefined ? {} : { debugPort }),
      ...(profile === undefined ? {} : { profile }),
    };
  }

  /** The run begins: its reports folder is made and the views hear of it. */
  private begin(job: RunJob): void {
    const folders = [...job.byFolder.keys()].map((folder) => folder.uri.fsPath);
    const named = jobProfile(job);
    job.reports = this.reports?.startRun({
      profile: profileOf(job),
      ...(job.profile === undefined ? {} : { profileName: job.profile.name }),
      ...(job.presetFiles === undefined ? {} : { presets: Object.fromEntries([...job.presetFiles].map(([folder, file]) => [folder.uri.fsPath, file])) }),
      folders,
      ...this.requests.recordedRequest(job),
      versions: { extension: EXTENSION_VERSION, ...testoVersion([...job.byFolder.keys()], named?.settings) },
    });
    if (job.reports !== undefined) {
      job.staging = new RunStaging(job.reports.id, nodeStagingFs);
    }
    job.began = true;
    this.shownProfile = named?.settings;
    if (job.reports !== undefined) {
      job.listeners.push(job.reports.recording);
    }
    job.observer.runStarted(folders);
  }

  private endJob(job: RunJob, stopped: boolean): void {
    for (const line of job.reports?.end(stopped) ?? []) {
      job.run.appendOutput(`${line.text}\r\n`);
      job.observer.notice(line.folder, line.text, false);
    }
    reportAbstract(job.run, this.tree, job.copies);
    job.run.end();
    if (job.began) {
      job.observer.runEnded(stopped);
    }
    job.reports?.close(this.requests.keysOf(job.started.all()));
  }

  private async runFolders(job: RunJob, stop: StopToken): Promise<void> {
    for (const [folder, targets] of job.byFolder) {
      if (stop.isCancellationRequested) {
        return;
      }
      await this.folders.run(job, folder, targets, stop);
    }
  }
}
