import { stat, readFile } from 'node:fs/promises';
import * as vscode from 'vscode';
import {
  coverageArguments,
  engineEnvironment,
  enginePhpArguments,
  flagReports,
  isBenchTarget,
} from '../coverage/arguments';
import { collectCoverage, type CoverageFiles, type CoverageProcess } from '../coverage/coverageRun';
import { fileSummary, statementsOf, type MergedFile } from '../coverage/merge';
import { listPhpModules, probeVerdict } from '../coverage/moduleProbe';
import { coverageSettings, type CoverageSettings } from '../coverage/settings';
import { CoverageByRun } from '../coverage/store';
import type { TestLocation } from '../testo/locationHint';
import type { RunObserver } from './runObserver';
import type { TestRunner } from './testRunner';

/** The `testo.coverage.*` settings of [scope], checked (criterion 25). */
export function readCoverageSettings(scope: vscode.Uri | undefined): CoverageSettings {
  const configuration = vscode.workspace.getConfiguration('testo.coverage', scope);
  return coverageSettings({
    formats: configuration.get<unknown>('formats'),
    level: configuration.get<unknown>('level'),
    engine: configuration.get<unknown>('engine'),
    options: configuration.get<unknown>('options'),
  });
}

/** The merged files behind the coverage each run added, until VS Code disposes the run (criteria 15, 26). */
export class CoverageStore {
  private readonly byRun = new CoverageByRun<vscode.TestRun, vscode.FileCoverage, MergedFile>();

  /** Adds one `FileCoverage` per merged file to [run] (criterion 14). */
  add(run: vscode.TestRun, merged: readonly MergedFile[]): void {
    if (merged.length === 0) {
      return;
    }
    const added: [vscode.FileCoverage, MergedFile][] = [];
    for (const file of merged) {
      const summary = fileSummary(file);
      const coverage = new vscode.FileCoverage(
        vscode.Uri.file(file.path),
        new vscode.TestCoverageCount(summary.statements.covered, summary.statements.total),
        summary.branches === undefined ? undefined : new vscode.TestCoverageCount(summary.branches.covered, summary.branches.total),
      );
      added.push([coverage, file]);
      run.addCoverage(coverage);
    }
    this.byRun.add(run, added);
    run.onDidDispose(() => {
      this.byRun.forget(run);
    });
  }

  /** The statements of [coverage], one per merged line with its branches (criterion 15). */
  details(coverage: vscode.FileCoverage): vscode.FileCoverageDetail[] {
    const file = this.byRun.fileOf(coverage);
    if (file === undefined) {
      return [];
    }
    return statementsOf(file).map(
      (statement) =>
        new vscode.StatementCoverage(
          statement.executed,
          new vscode.Position(statement.line, 0),
          statement.branches.map((executed) => new vscode.BranchCoverage(executed)),
        ),
    );
  }
}

/** The file system as the end of a coverage run reads it. */
const DISK: CoverageFiles = {
  modifiedAt: (path) => stat(path).then((stats) => stats.mtimeMs, () => undefined),
  read: (path) => readFile(path, 'utf8'),
};

/** What one coverage process is started with besides the Run profile's arguments, and how it reports its exit. */
export interface CoverageProcessStart {
  /** Testo arguments after the Run profile's own. */
  readonly testoArguments: readonly string[];
  /** PHP arguments before the Testo script. */
  readonly phpArguments: readonly string[];
  /** The child's whole environment; absent: the extension's own is inherited. */
  readonly environment?: Readonly<Record<string, string | undefined>>;
  /** The process has exited; [ran] is false when PHP could not start. */
  exited(ran: boolean): void;
}

/** The coverage side of one run of the Coverage profile: the probe, the arguments of each process, and its end. */
export class CoverageJob {
  private readonly processes: CoverageProcess[] = [];

  constructor(
    private readonly run: vscode.TestRun,
    private readonly store: CoverageStore,
    private readonly observer: RunObserver,
    private readonly startedAt: number,
    /** The kinds of a method or function test at [location], for the bench rule. */
    private readonly kindsOf: (location: TestLocation) => readonly string[] | undefined,
  ) {}

  /**
   * Lists PHP's modules for the engine of [folder] (criterion 27). False when no process of the folder may start: the
   * engine's extension is not loaded or PHP does not start.
   */
  async admit(folder: vscode.WorkspaceFolder, php: string, cwd: string): Promise<boolean> {
    const { engine } = readCoverageSettings(folder.uri);
    if (engine === 'none') {
      return true;
    }
    const verdict = probeVerdict(await listPhpModules(php, cwd), engine, php);
    if (verdict.kind === 'run') {
      return true;
    }
    this.run.appendOutput(`${verdict.message}\r\n`);
    this.observer.notice(folder.uri.fsPath, verdict.message, verdict.kind === 'refuse');
    if (verdict.kind === 'refuse') {
      void vscode.window.showErrorMessage(verdict.message);
      return false;
    }
    return true;
  }

  /**
   * The start of a coverage process of [folder] in [cwd] that runs [targets] (criteria 2–5); [processFolder] is its
   * folder of the run, undefined when the run has none, which leaves only a bare `--coverage`.
   */
  process(
    folder: vscode.WorkspaceFolder,
    cwd: string,
    targets: readonly TestLocation[],
    processFolder: string | undefined,
    testoVersion: string | undefined,
  ): CoverageProcessStart {
    const configured = readCoverageSettings(folder.uri);
    const settings = processFolder === undefined ? { ...configured, formats: [] } : configured;
    const benches = targets.map((target) => isBenchTarget(target, this.kindsOf(target)));
    const testoArguments = coverageArguments({
      settings,
      testoVersion,
      processFolder: processFolder ?? cwd,
      benchTarget: benches.includes(true),
    });
    const environment = engineEnvironment(settings.engine, process.env);
    return {
      testoArguments,
      phpArguments: enginePhpArguments(settings.engine),
      ...(environment === undefined ? {} : { environment }),
      exited: (ran) => {
        this.processes.push({
          folder: folder.uri.fsPath,
          cwd,
          reports: processFolder === undefined ? [] : flagReports(settings.formats, processFolder),
          ran,
          engine: settings.engine,
          benchOnly: benches.length > 0 && !benches.includes(false),
        });
      },
    };
  }

  /** The last process has exited: reads the reports and adds their coverage, unless [token] cancelled the run. */
  async finish(token: vscode.CancellationToken): Promise<void> {
    const collected = await collectCoverage(
      { startedAt: this.startedAt, processes: this.processes, cancelled: () => token.isCancellationRequested },
      DISK,
    );
    if (collected === undefined) {
      return;
    }
    for (const line of collected.output) {
      this.run.appendOutput(`${line}\r\n`);
    }
    for (const warning of collected.warnings) {
      this.run.appendOutput(`${warning}\r\n`);
      void vscode.window.showWarningMessage(warning);
    }
    this.store.add(this.run, collected.files);
  }
}

/** The «Coverage» run profile of [controller], for every item the Run profile accepts (criteria 1, 15). */
export function registerCoverageProfile(controller: vscode.TestController, runner: TestRunner): vscode.TestRunProfile {
  const profile = controller.createRunProfile(
    'Coverage',
    vscode.TestRunProfileKind.Coverage,
    (request, token) => runner.coverage(request, token),
    true,
  );
  profile.loadDetailedCoverage = (_run, coverage) => Promise.resolve(runner.coverageStore.details(coverage));
  return profile;
}
