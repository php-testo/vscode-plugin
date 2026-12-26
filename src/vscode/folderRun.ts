import { existsSync } from 'node:fs';
import * as vscode from 'vscode';
import { buildInvocations, processArguments } from '../testo/commandLine';
import { mutationRunnerOptions } from '../testo/infection/mutationProfile';
import { applyProfile, baseEnvironment, processLaunch } from '../testo/profileRun';
import { runFilterProfile } from '../testo/runPresets/activePreset';
import { containerCwdWarning, hostProbe, prefixStartError, processCommand } from '../testo/containerCommand';
import { installedTestoVersion } from '../testo/installedVersion';
import { debugPhpOptions } from '../testo/debugLaunch';
import type { StopToken } from '../testo/debugRun';
import type { TestLocation } from '../testo/locationHint';
import { folderProblem, PathMapper } from '../testo/pathMapping';
import { scopeInContainer, scopeInvocation } from '../testo/runScope';
import { SettingNotices } from '../testo/settingNotices';
import { outputFolder } from '../testo/staging';
import { testoNotFound } from '../testo/testoTask';
import { runProcess, stopInContainer, type ProcessSpec } from '../testo/testoProcess';
import { PhpLocator } from './phpLocator';
import { profileFor, type RunJob } from './runJob';
import { runPathsOf } from './runPaths';
import { RunSession } from './runSession';
import { readSettings, type TestoSettings } from './settings';
import type { TestTree } from './testTree';

const WINDOWS_HOST = process.platform === 'win32';

/** Runs the Testo processes of one workspace folder of a run. */
export class FolderRunner {
  private readonly settingNotices = new SettingNotices();

  constructor(
    private readonly tree: TestTree,
    private readonly phpLocator: PhpLocator,
  ) {}

  async run(
    job: RunJob,
    folder: vscode.WorkspaceFolder,
    targets: TestLocation[] | undefined,
    token: StopToken,
  ): Promise<void> {
    const { run } = job;
    const { settings, executable, cwd, mapper, invocations, profiled } = this.planOf(job, folder, targets);
    const php = await this.phpLocator.binaryOf(folder, settings);
    const prefix = settings.commandPrefix;
    this.warnAboutSettings(job, folder, settings, mapper);
    const problem = folderProblem({ mapper, prefixed: prefix.length > 0, windowsHost: WINDOWS_HOST, cwd, script: executable });
    if (problem !== undefined) {
      this.tell(job, folder, problem, 'error');
      return;
    }
    const skipped = [...invocations.outside.map((outside) => `Skipped ${outside}: it is outside the working directory ${cwd}.`), ...profiled.skipped];
    for (const notice of skipped) {
      run.appendOutput(`${notice}\r\n`);
      job.observer.notice(folder.uri.fsPath, notice, false);
    }
    if (!existsSync(executable)) {
      const message = testoNotFound(executable);
      run.appendOutput(`${message}\r\n`);
      job.observer.notice(folder.uri.fsPath, message, true);
      void vscode.window.showErrorMessage(message);
      return;
    }
    const environment = baseEnvironment(process.env, settings.env, WINDOWS_HOST);
    const probe = hostProbe(settings, php, mapper.toContainer(cwd), process.env, WINDOWS_HOST);
    if (job.coverage !== undefined && !(await job.coverage.admit(folder, php, probe, cwd, token))) {
      return;
    }
    const testoVersion = job.coverage === undefined ? undefined : installedTestoVersion(executable);
    for (const { parts, targets: processTargets } of profiled.processes) {
      if (token.isCancellationRequested) {
        return;
      }
      const index = job.processes.next++;
      const staged = prefix.length === 0 ? undefined : job.staging.prepare(cwd, index);
      const processFolder = job.reports?.processFolder(index);
      const coverage = job.coverage?.process(
        folder,
        cwd,
        processTargets,
        processFolder,
        testoVersion,
        staged === undefined || processFolder === undefined ? undefined : outputFolder(processFolder, staged, mapper),
        staged === undefined ? undefined : { cwd: mapper.toContainer(cwd), toHost: (file) => mapper.toHost(file) },
        { environment, profileTypes: parts.types ?? [] },
      );
      const report = job.reports?.argumentsFor(
        index,
        folder.uri,
        settings.runnerOptions,
        executable,
        (processFolder) => outputFolder(processFolder, staged, mapper),
        profileFor(job, folder)?.settings,
        job.mutation,
      );
      if (report?.notice !== undefined) {
        run.appendOutput(`${report.notice}\r\n`);
        job.observer.notice(folder.uri.fsPath, report.notice, false);
      }
      const testo = processArguments({ ...parts, coverage: coverage?.testoArguments ?? [], reports: report?.flags ?? [] });
      const launch = processLaunch({
        inherited: process.env,
        env: settings.env,
        phpOptions: settings.phpOptions,
        namesIgnoreCase: WINDOWS_HOST,
        prefixed: prefix.length > 0,
        ...(job.debugPort === undefined ? {} : { debugOptions: debugPhpOptions(job.debugPort) }),
        ...(coverage === undefined ? {} : { coverage }),
      });
      const command = processCommand({
        prefix,
        php,
        phpOptions: launch.phpOptions,
        script: executable,
        testoArguments: testo,
        mapper,
        cwd,
        pidFile: staged?.pidFile ?? '',
        variables: launch.variables,
      });
      const childEnvironment = launch.environment;
      const toHost = (file: string): string => mapper.toHost(file);
      const reportContainer =
        staged === undefined ? undefined : { stagingFolder: mapper.toContainer(staged.process), processFolder, toHost };
      const spec: ProcessSpec = {
        output: new RunSession(
          run,
          this.tree,
          job.started,
          job.copies,
          (announced) => {
            job.reports?.announce(index, cwd, folder.uri.fsPath, announced, reportContainer);
            coverage?.announce(announced, reportContainer);
          },
          toHost,
        ),
        command,
        startError: (reason) =>
          prefix.length === 0
            ? `Could not start ${php}: ${reason}. Set testo.php to the PHP interpreter.`
            : prefixStartError(prefix, reason),
        ...(childEnvironment === undefined ? {} : { environment: childEnvironment }),
        ...(staged === undefined
          ? {}
          : {
              stopInContainer: (closed: Promise<void>) => stopInContainer(job.staging, prefix, mapper, cwd, index, closed),
              // The run has ended by then, so its warnings show only as notifications.
              afterAbandoned: () => {
                for (const warning of job.staging.cleanUp(cwd, index, job.reports?.processFolder(index))) {
                  void vscode.window.showWarningMessage(warning);
                }
              },
            }),
        cwd: coverage?.cwd ?? cwd,
        folder: folder.uri.fsPath,
        index,
        listener: job.observer,
        warn: (message) => {
          void vscode.window.showWarningMessage(message);
        },
        error: (message) => {
          void vscode.window.showErrorMessage(message);
        },
      };
      const end = await runProcess(spec, token);
      // A process still running in the container keeps its staging folder and pid file (S10 criterion 19).
      if (staged !== undefined && end !== 'abandoned') {
        for (const warning of job.staging.cleanUp(cwd, index, job.reports?.processFolder(index))) {
          this.tell(job, folder, warning, 'warning');
        }
      }
      job.reports?.exited(index);
      coverage?.exited(end === 'closed');
    }
  }

  /** The settings, paths and Testo processes of [folder] in [job]; a Mutation-profile run drops the user's report flags (Q8). */
  planOf(job: RunJob, folder: vscode.WorkspaceFolder, targets: TestLocation[] | undefined) {
    const read = readSettings(folder.uri, profileFor(job, folder)?.settings);
    const settings = job.mutation ? { ...read, runnerOptions: mutationRunnerOptions(read.runnerOptions) } : read;
    const { executable, config, cwd } = runPathsOf(folder, settings);
    const mapper = new PathMapper(settings.pathMappings.mappings, WINDOWS_HOST);
    const options = { runnerOptions: settings.runnerOptions, ...(config === undefined ? {} : { config: mapper.toContainer(config) }) };
    const invocations =
      job.scope === undefined
        ? buildInvocations(targets, cwd, options)
        : { processes: [{ leading: scopeInvocation(scopeInContainer(job.scope, (path) => mapper.toContainer(path)), options), selectors: [] }], targetLists: [[]], outside: [] };
    const profiled = applyProfile(invocations.processes, invocations.targetLists, runFilterProfile(profileFor(job, folder), job.folderFilters === true, settings.filter));
    return { settings, executable, cwd, mapper, invocations, profiled };
  }

  /** The warnings of S10 criteria 2 and 7 and of a bad testo.commandPrefix, once per settings change. */
  private warnAboutSettings(job: RunJob, folder: vscode.WorkspaceFolder, settings: TestoSettings, mapper: PathMapper): void {
    const key = folder.uri.fsPath;
    if (this.settingNotices.fresh(key, 'pathMappings', settings.pathMappings.raw)) {
      for (const problem of settings.pathMappings.problems) {
        this.tell(job, folder, problem, 'warning');
      }
    }
    const prefixProblem = settings.commandPrefixSetting.problem;
    if (this.settingNotices.fresh(key, 'commandPrefix', settings.commandPrefixSetting.raw) && prefixProblem !== undefined) {
      this.tell(job, folder, prefixProblem, 'warning');
    }
    const containerCwd = containerCwdWarning(settings.commandPrefix, mapper);
    if (this.settingNotices.fresh(key, 'containerCwd', [settings.commandPrefix, settings.pathMappings.raw]) && containerCwd !== undefined) {
      this.tell(job, folder, containerCwd, 'warning');
    }
  }

  /** A line in the run's output and a notice in the panel; [popup] also shows it as a notification. */
  private tell(job: RunJob, folder: vscode.WorkspaceFolder, text: string, popup: 'error' | 'warning' | undefined): void {
    job.run.appendOutput(`${text}\r\n`);
    job.observer.notice(folder.uri.fsPath, text, popup === 'error');
    if (popup === 'error') {
      void vscode.window.showErrorMessage(text);
    } else if (popup === 'warning') {
      void vscode.window.showWarningMessage(text);
    }
  }
}
