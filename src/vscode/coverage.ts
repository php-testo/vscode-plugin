import { stat, readFile } from 'node:fs/promises';
import * as vscode from 'vscode';
import { turbocovPathsProblem } from '../coverage/arguments';
import { coverageProcess, type CoverageProcessStart } from '../coverage/coverageProcess';
import { collectCoverage, type ContainerSide, type CoverageFiles, type CoverageProcess } from '../coverage/coverageRun';
import { fileSummary, statementsOf, type MergedFile } from '../coverage/merge';
import { listPhpModules, probeVerdict, type ProbeVerdict } from '../coverage/moduleProbe';
import { coverageSettings, type CoverageSettings } from '../coverage/settings';
import { settingReader, type ProfileValues } from './settings';
import { keyOfItem, linesOfTest, testsByLine } from '../coverage/perTest';
import { CoverageByRun } from '../coverage/store';
import type { StopToken } from '../testo/debugRun';
import type { TestLocation } from '../testo/locationHint';
import type { ReportedTests } from './coveringTestsLens';
import type { RunObserver } from '../testo/runObserver';
import type { TestRunner } from './testRunner';
import type { TestTree } from './testTree';

/** The `testo.coverage.*` settings of [scope], checked (criterion 25); a named profile's [values] over them (S11 criterion 7). */
export function readCoverageSettings(scope: vscode.Uri | undefined, values?: ProfileValues): CoverageSettings {
  const get = settingReader(scope, values);
  return coverageSettings({
    formats: get('coverage.formats'),
    level: get('coverage.level'),
    engine: get('coverage.engine'),
    options: get('coverage.options'),
    turbocovPaths: get('coverage.turbocovPaths'),
  });
}

/** A merged file as the store keeps it: the file, and the key of each of its covering test items. */
interface StoredFile {
  readonly file: MergedFile;
  readonly keys: ReadonlyMap<vscode.TestItem, string>;
}

/** The merged files behind the coverage each run added, until VS Code disposes the run (criteria 15–17, 26). */
export class CoverageStore {
  private readonly byRun = new CoverageByRun<vscode.TestRun, vscode.FileCoverage, StoredFile>();

  private readonly perTestAdded = new vscode.EventEmitter<{
    run: vscode.TestRun;
    startedAt: number;
    files: readonly ReportedTests[];
  }>();
  /** The covering test items of each line of the files a run added, for the lens (criterion 19). */
  readonly onDidAddPerTest = this.perTestAdded.event;

  /**
   * Adds one `FileCoverage` per merged file to [run] (criterion 14), with the items of its covering tests among
   * [items], the method and function items by key (criterion 16). [startedAt] is when the run started.
   */
  add(run: vscode.TestRun, startedAt: number, merged: readonly MergedFile[], items: ReadonlyMap<string, vscode.TestItem>): void {
    if (merged.length === 0) {
      return;
    }
    const added: [vscode.FileCoverage, StoredFile][] = [];
    const perTest: ReportedTests[] = [];
    const keyedItems = new Map([...items].map(([key, item]) => [key, [item, key] as const]));
    for (const file of merged) {
      const summary = fileSummary(file);
      const byLine = testsByLine(file, keyedItems);
      const keyed = [...new Set([...byLine.values()].flat())];
      if (byLine.size > 0) {
        perTest.push({ path: file.path, tests: new Map([...byLine].map(([line, tests]) => [line, tests.map(([item]) => item)])) });
      }
      const coverage = new vscode.FileCoverage(
        vscode.Uri.file(file.path),
        new vscode.TestCoverageCount(summary.statements.covered, summary.statements.total),
        summary.branches === undefined ? undefined : new vscode.TestCoverageCount(summary.branches.covered, summary.branches.total),
        undefined,
        keyed.length === 0 ? undefined : keyed.map(([item]) => item),
      );
      added.push([coverage, { file, keys: new Map(keyed) }]);
      run.addCoverage(coverage);
    }
    this.byRun.add(run, added);
    run.onDidDispose(() => {
      this.byRun.forget(run);
    });
    if (perTest.length > 0) {
      this.perTestAdded.fire({ run, startedAt, files: perTest });
    }
  }

  /** The statements of [coverage], one per merged line with its branches (criterion 15). */
  details(coverage: vscode.FileCoverage): vscode.FileCoverageDetail[] {
    const stored = this.byRun.fileOf(coverage);
    if (stored === undefined) {
      return [];
    }
    return statementsOf(stored.file).map(
      (statement) =>
        new vscode.StatementCoverage(
          statement.executed,
          new vscode.Position(statement.line, 0),
          statement.branches.map((executed) => new vscode.BranchCoverage(executed)),
        ),
    );
  }

  /** One executed statement per line of [coverage] that [test] covers (criterion 17). */
  detailsForTest(coverage: vscode.FileCoverage, test: vscode.TestItem): vscode.FileCoverageDetail[] {
    const stored = this.byRun.fileOf(coverage);
    const key = stored?.keys.get(test);
    if (stored === undefined || key === undefined) {
      return [];
    }
    return linesOfTest(stored.file, key).map((line) => new vscode.StatementCoverage(true, new vscode.Position(line - 1, 0)));
  }
}

/** The method and function items of [tree] in the workspace folders of [folders], by covering-test key (criterion 16). */
export function testItemsByKey(tree: TestTree, folders: ReadonlySet<string>): Map<string, vscode.TestItem> {
  const items = new Map<string, vscode.TestItem>();
  const visit = (item: vscode.TestItem): void => {
    const location = tree.locationOf(item);
    const key = location === undefined ? undefined : keyOfItem(location, tree.kindsOf(location) !== undefined);
    if (key !== undefined) {
      items.set(key, item);
    }
    tree.childrenOf(item).forEach(visit);
  };
  const inFolders = (root: vscode.TestItem): boolean => {
    const folder = root.uri === undefined ? undefined : vscode.workspace.getWorkspaceFolder(root.uri);
    return folder !== undefined && folders.has(folder.uri.fsPath);
  };
  tree.roots().filter(inFolders).forEach(visit);
  return items;
}

/** The file system as the end of a coverage run reads it. */
const DISK: CoverageFiles = {
  modifiedAt: (path) => stat(path).then((stats) => stats.mtimeMs, () => undefined),
  read: (path) => readFile(path, 'utf8'),
};

/** What one coverage process is started with besides the Run profile's arguments, and how it reports its exit. */
export type CoverageProcessHooks = Omit<CoverageProcessStart, 'notes' | 'exited'> & {
  /** The process has exited; [ran] is false when PHP could not start. */
  exited(ran: boolean): void;
};

/** The coverage side of one run of the Coverage profile: the probe, the arguments of each process, and its end. */
export class CoverageJob {
  private readonly processes: CoverageProcess[] = [];

  constructor(
    private readonly run: vscode.TestRun,
    private readonly store: CoverageStore,
    private readonly observer: RunObserver,
    private readonly startedAt: number,
    private readonly tree: TestTree,
    /** The run-time keys of the profile a folder runs under (spec S11, criterion 7; spec S14, criterion 12). */
    private readonly valuesOf: (folder: vscode.WorkspaceFolder) => ProfileValues | undefined = () => undefined,
    /** Changes the settings of each process: the Mutation profile adds coverage-xml (spec S9, criterion 1). */
    private readonly adjust: (settings: CoverageSettings) => CoverageSettings = (settings) => settings,
  ) {}

  /**
   * Lists PHP's modules for the engine of [folder] (criterion 27) by running [probe] in [cwd]: `testo.php`, or under a
   * prefix the prefix (S10 criterion 12). False when no process of the folder may start: the engine's extension is not
   * loaded, PHP does not start, or the run was cancelled.
   */
  async admit(
    folder: vscode.WorkspaceFolder,
    php: string,
    probe: { readonly file: string; readonly leading: readonly string[]; readonly environment?: Readonly<Record<string, string | undefined>> },
    cwd: string,
    token: StopToken,
  ): Promise<boolean> {
    const settings = readCoverageSettings(folder.uri, this.valuesOf(folder));
    const { engine } = settings;
    if (engine === 'none') {
      return true;
    }
    const problem = turbocovPathsProblem(settings);
    if (problem !== undefined) {
      return this.admitted(folder, { kind: 'refuse', message: problem });
    }
    const modules = await listPhpModules(probe.file, cwd, probe.leading, token, probe.environment);
    return modules !== undefined && this.admitted(folder, probeVerdict(modules, engine, php));
  }

  /** Whether [verdict] lets [folder] run; a refusal or a warning goes to the run output and the panel first. */
  private admitted(folder: vscode.WorkspaceFolder, verdict: ProbeVerdict): boolean {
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
   * folder of the run, undefined when the run has none, which leaves only a bare `--coverage`; [containerFolder] is
   * where the process writes its outputs as the container names it, and [container] how it names the files of its
   * reports, under a prefix (S10 criteria 17, 18).
   */
  process(
    folder: vscode.WorkspaceFolder,
    cwd: string,
    targets: readonly TestLocation[],
    processFolder: string | undefined,
    testoVersion: string | undefined,
    containerFolder: string | undefined,
    container: ContainerSide | undefined,
    /** The inherited environment with `testo.env`, and the profile's `--type` values (spec S11, criteria 3, 9). */
    from: { readonly environment: Readonly<Record<string, string | undefined>>; readonly profileTypes: readonly string[] },
  ): CoverageProcessHooks {
    const start = coverageProcess({
      folder: folder.uri.fsPath,
      cwd,
      settings: this.adjust(readCoverageSettings(folder.uri, this.valuesOf(folder))),
      profileTypes: from.profileTypes,
      targets,
      kindsOf: (location) => this.tree.kindsOf(location),
      processFolder,
      testoVersion,
      ...(containerFolder === undefined ? {} : { containerFolder }),
      ...(container === undefined ? {} : { container }),
      environment: from.environment,
      platform: process.platform,
    });
    for (const note of start.notes) {
      this.run.appendOutput(`${note}\r\n`);
    }
    return {
      ...start,
      exited: (ran) => {
        this.processes.push(start.exited(ran));
      },
    };
  }

  /** The last process has exited: reads the reports and adds their coverage, unless [token] cancelled the run. */
  async finish(token: StopToken): Promise<void> {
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
    this.store.add(this.run, this.startedAt, collected.files, testItemsByKey(this.tree, new Set(this.processes.map((each) => each.folder))));
  }
}

/** The «Coverage» run profile of [controller], for every item the Run profile accepts (criteria 1, 15). */
export function registerCoverageProfile(
  controller: vscode.TestController,
  runner: TestRunner,
  /** The Mutation profile is a Coverage-kind profile of its own (spec S9, criterion 1, Q1). */
  mutation = false,
): vscode.TestRunProfile {
  const profile = controller.createRunProfile(
    mutation ? 'Mutation' : 'Coverage',
    vscode.TestRunProfileKind.Coverage,
    (request, token) => (mutation ? runner.mutation(request, token) : runner.coverage(request, token)),
    !mutation,
  );
  profile.loadDetailedCoverage = (_run, coverage) => Promise.resolve(runner.coverageStore.details(coverage));
  profile.loadDetailedCoverageForTest = (_run, coverage, test) => Promise.resolve(runner.coverageStore.detailsForTest(coverage, test));
  return profile;
}
