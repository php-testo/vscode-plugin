import { readFile } from 'node:fs/promises';
import * as path from 'node:path';
import * as vscode from 'vscode';
import { settingReader, type ProfileValues } from './settings';
import { htmlNeedsNewerTesto, reportArguments } from '../testo/commandLine';
import { installedTestoVersion } from '../testo/installedVersion';
import { LatestRun } from '../testo/latestRun';
import {
  AnnouncedReports,
  NO_REPORT,
  pickEntries,
  reportSettings,
  reportTabHtml,
  reportTabKey,
  revealLabel,
  RunReports,
  type OpenIn,
  type ReportButton,
  type ReportEffect,
  type ReportMenuAction,
  type ReportSettings,
} from '../testo/reports';
import { historyKeep } from '../testo/retention';
import { RunFolders, type ReportContainer, type RunFolder, type RunStart } from '../testo/runFolders';
import type { WrittenReport } from '../testo/runManifest';
import type { RunEvent } from '../testo/runReader';
import { RunRecording, type RunSummary } from '../testo/runRecording';

type ReportEvent = Extract<RunEvent, { kind: 'report' }>;

/** Where errors of the report tab go besides the error message: the «Testo» output channel. */
export interface ReportLog {
  error(message: string): void;
}

/** The `testo.reports.*` settings of [scope], checked (criterion 20); a named profile's [values] over them (S11 criterion 7). */
export function readReportSettings(scope: vscode.Uri | undefined, values?: ProfileValues): ReportSettings {
  const get = settingReader(scope, values);
  return reportSettings({
    html: get('reports.html'),
    junit: get('reports.junit'),
    openIn: get('reports.openIn'),
    autoOpen: get('reports.autoOpen'),
    notify: get('reports.notify'),
  });
}

/** The reports of every run: their folders, «Testo: Open Report», the report tabs and the browser (S5). */
export class ReportService implements vscode.Disposable {
  private readonly folders: RunFolders;
  private readonly tabs = new Map<string, vscode.WebviewPanel>();
  private latest: readonly WrittenReport[] = [];
  private latestNumber: NameNumber = () => 1;
  private loads = 0;
  /** The latest started run: the one the panel shows, unless it shows [replay]. */
  private readonly current = new LatestRun<ReportRun>();
  /** The report buttons of the replay the panel shows, until a run starts (S7 criterion 15). */
  private replay: { readonly id: string; readonly reports: RunReports } | undefined;
  private readonly archived = new vscode.EventEmitter<void>();
  /** Fires when a run is archived or the cleanup at its end deleted runs (S7 criterion 25). */
  readonly onDidArchive = this.archived.event;
  private readonly started = new vscode.EventEmitter<void>();
  /** Fires when a run starts: the panel shows it from now on. */
  readonly onDidStartRun = this.started.event;

  /** [buttons] hears the report buttons of the latest run each time they change (criteria 15–17). */
  constructor(
    storage: vscode.Uri,
    private readonly log: ReportLog,
    private readonly buttons: (buttons: readonly ReportButton[]) => void = () => undefined,
    /** Whether a mutation run of a run folder may still be going, which keeps the Testo run (S9 criterion 27). */
    busy: (folder: string) => boolean = () => false,
    /** Deletes a run folder; throws when it cannot (S9: not while a mutation run of it may be going). */
    remove?: (folder: string) => void,
  ) {
    this.folders = new RunFolders(storage.fsPath, Date.now, remove, busy);
  }

  /** The run folders: the history lists, keeps, clears and replays them (S7). */
  get history(): RunFolders {
    return this.folders;
  }

  /** The id of the latest started run, or undefined when there is none. */
  currentRunId(): string | undefined {
    return this.current.get()?.id;
  }

  /** The panel shows the replay of run [id] with the report buttons of [reports] (S7 criterion 15). */
  showReplay(id: string, reports: RunReports): void {
    this.replay = { id, reports };
    this.buttons(reports.buttons(REVEAL_LABEL));
  }

  /** Starts the reports of a run that [start] describes (criterion 5; S7 criterion 2); undefined when its folder cannot be made. */
  startRun(start: RunStart): ReportRun | undefined {
    this.replay = undefined;
    try {
      return this.current.start(() => this.newRun(this.folders.start(start)));
    } catch (error) {
      this.log.error(`Cannot create the Testo run folder, so this run writes no report: ${error instanceof Error ? error.message : String(error)}`);
      return undefined;
    } finally {
      // The panel shows the live run from now on, also one without a folder: a replay's title and actions go.
      this.started.fire();
    }
  }

  private newRun(folder: RunFolder): ReportRun {
    const run: ReportRun = new ReportRun(
      folder,
      new RunReports(readReportSettings(undefined)),
      (id, written, number, cancelled, summary) => this.ended(id, written, number, cancelled, summary),
      (buttons) => {
        if (this.current.is(run)) {
          this.buttons(buttons);
        }
      },
      (message) => {
        this.log.error(message);
      },
    );
    return run;
  }

  /** The user pressed the report button of [path] in the panel, or picked [action] in its menu (criteria 18, 19). */
  act(path: string, action: 'press' | ReportMenuAction): Promise<void> {
    return this.logged(this.perform(path, action));
  }

  private async perform(path: string, action: 'press' | ReportMenuAction): Promise<void> {
    const replay = this.replay;
    const openIn = readReportSettings(undefined).openIn;
    const effect = replay === undefined ? this.current.get()?.act(path, action, openIn) : replay.reports.act(path, action, openIn);
    if (replay !== undefined) {
      this.buttons(replay.reports.buttons(REVEAL_LABEL));
    }
    switch (effect?.kind) {
      case 'open':
        await this.open(effect.report, effect.how, replay === undefined ? this.latestNumber : (report) => replay.reports.nameNumber(report));
        return;
      case 'reveal':
        await vscode.commands.executeCommand('revealFileInOS', vscode.Uri.file(effect.path));
        return;
      case 'copy':
        await vscode.env.clipboard.writeText(effect.path);
        return;
      case undefined:
        return;
    }
  }

  /** The written reports of the latest ended run. */
  latestReports(): readonly WrittenReport[] {
    return this.latest;
  }

  /** «Testo: Open Report» (criterion 9). */
  openLatest(): Promise<void> {
    return this.openOneOf(this.latest, this.latestNumber);
  }

  /** Opens [report] in a tab or the browser (criteria 10–12). */
  async open(report: WrittenReport, how: OpenIn, number: NameNumber = this.latestNumber): Promise<void> {
    if (how === 'browser') {
      await vscode.env.openExternal(vscode.Uri.file(report.path));
      return;
    }
    await this.showInTab(report, number(report));
  }

  dispose(): void {
    this.archived.dispose();
    this.started.dispose();
    for (const tab of this.tabs.values()) {
      tab.dispose();
    }
  }

  private ended(id: string, written: readonly WrittenReport[], number: NameNumber, cancelled: boolean, summary: RunSummary): RunEndActions {
    const keep = historyKeep(vscode.workspace.getConfiguration('testo.history').get<unknown>('keep'));
    // The run the panel shows stays on disk, a `discard` one too, as Clear History spares it (S7 criterion 7).
    const shown = this.replay?.id ?? this.current.get()?.id;
    const failure = this.folders.end(id, { ...summary, reports: written, cancelled }, keep, shown);
    if (failure !== undefined) {
      this.log.error(failure);
    }
    this.archived.fire();
    this.latest = written;
    this.latestNumber = number;
    return {
      open: (report, how) => this.logged(this.open(report, how, number)),
      openOneOf: () => this.logged(this.openOneOf(written, number)),
    };
  }

  /** [opening], with a failure (`openExternal` refused, a tab that cannot be made) written to the Testo output channel. */
  private logged(opening: Promise<void>): Promise<void> {
    return opening.catch((error: unknown) => {
      this.log.error(`Cannot open the Testo report: ${error instanceof Error ? error.message : String(error)}`);
    });
  }

  private async openOneOf(written: readonly WrittenReport[], number: NameNumber): Promise<void> {
    const entries = pickEntries(written);
    const how = readReportSettings(undefined).openIn;
    const [first] = entries;
    if (first === undefined) {
      void vscode.window.showInformationMessage(NO_REPORT);
      return;
    }
    const picked = entries.length === 1 ? first : await vscode.window.showQuickPick(entries, { placeHolder: 'Open a Testo report' });
    if (picked !== undefined) {
      await this.open(picked.report, how, number);
    }
  }

  private async showInTab(report: WrittenReport, number: number): Promise<void> {
    let page: string;
    try {
      page = await readFile(report.path, 'utf8');
    } catch (error) {
      const message = `Cannot read the Testo report ${report.path}: ${error instanceof Error ? error.message : String(error)}`;
      this.log.error(message);
      void vscode.window.showErrorMessage(message);
      return;
    }
    const folder = vscode.Uri.file(path.dirname(report.path));
    const options = { enableScripts: true, localResourceRoots: [folder] };
    const key = reportTabKey(report.folder, report.name, number);
    let tab = this.tabs.get(key);
    if (tab === undefined) {
      tab = vscode.window.createWebviewPanel('testo.report', report.name, vscode.ViewColumn.Active, { ...options, retainContextWhenHidden: true });
      const created = tab;
      created.onDidDispose(() => this.tabs.delete(key));
      this.tabs.set(key, created);
    } else {
      tab.webview.options = options;
      tab.reveal();
    }
    const base = `${tab.webview.asWebviewUri(folder).toString()}/`;
    // A changed document makes the webview load it again, also when the file is the same as last time (criterion 11).
    tab.webview.html = `${reportTabHtml(page, base, tab.webview.cspSource)}<!-- load ${String(++this.loads)} -->`;
  }
}

/** The name number of a written report of a run, as its button shows it (criteria 11, 15). */
type NameNumber = (report: WrittenReport) => number;

/** What the end of a run may do with its reports once the service recorded them. */
interface RunEndActions {
  open(report: WrittenReport, how: OpenIn): Promise<void>;
  openOneOf(): Promise<void>;
}

/** The reports of one run: its folder, each process's flags and announced reports, and what its end does. */
export class ReportRun {
  private readonly announced: AnnouncedReports;
  /** The archive of this run: give it the run's events (S7 criteria 1, 3, 6). */
  readonly recording: RunRecording;
  /** Set by {@link end}, taken by {@link close}. */
  private ending: { cancelled: boolean; written: readonly WrittenReport[]; decided: ReturnType<RunReports['end']> } | undefined;

  constructor(
    private readonly folder: RunFolder,
    private readonly decisions: RunReports,
    private readonly ended: (
      id: string,
      written: readonly WrittenReport[],
      number: NameNumber,
      cancelled: boolean,
      summary: RunSummary,
    ) => RunEndActions,
    private readonly buttons: (buttons: readonly ReportButton[]) => void,
    logError: (message: string) => void,
  ) {
    this.announced = new AnnouncedReports(folder.startedAt);
    this.recording = new RunRecording({ folder: folder.path, startedAt: folder.startedAt, now: Date.now, folderName, failed: logError });
  }

  /** The run's id, the name of its folder. */
  get id(): string {
    return this.folder.id;
  }

  /**
   * The report flags of process [index] in workspace folder [folder], and the version line when it is the run's first
   * (criteria 1–4). [executable] is the Testo script, for its installed version. [outputFolder] turns the process
   * folder into the one the process writes to (S10 criterion 18).
   */
  argumentsFor(
    index: number,
    folder: vscode.Uri,
    runnerOptions: readonly string[],
    executable: string,
    outputFolder: (processFolder: string) => string = (processFolder) => processFolder,
    values?: ProfileValues,
    /** The run needs JUnit whatever the settings say: Infection reads it (spec S9, criterion 1). */
    junit?: boolean,
  ): { flags: string[]; notice?: string } {
    const settings = readReportSettings(folder, values);
    const version = settings.html ? installedTestoVersion(executable) : undefined;
    const plan = { html: settings.html, junit: settings.junit || junit === true, ...(version === undefined ? {} : { testoVersion: version }) };
    const flags = reportArguments(runnerOptions, plan, outputFolder(this.folder.processFolder(index)));
    const notice = this.decisions.versionNotice(htmlNeedsNewerTesto(runnerOptions, plan));
    return notice === undefined ? { flags } : { flags, notice };
  }

  /** The run's folder, `runs/<id>`. */
  get path(): string {
    return this.folder.path;
  }

  /** The folder of process [index] of the run, where its reports go. */
  processFolder(index: number): string {
    return this.folder.processFolder(index);
  }

  /**
   * Testo of process [index], started in [cwd] for workspace folder [folder], announced [report] (criterion 6);
   * [container] says how a process under a prefix names it (S10 criterion 16).
   */
  announce(index: number, cwd: string, folder: string, report: ReportEvent, container?: ReportContainer): void {
    this.announced.announce(index, cwd, folder, report, container);
    this.decisions.announce(report);
    this.showButtons();
  }

  /** A press of the report button of [path], or the menu entry [action] (criteria 18, 19). */
  act(path: string, action: 'press' | ReportMenuAction, openIn: OpenIn): ReportEffect | undefined {
    const effect = this.decisions.act(path, action, openIn);
    this.showButtons();
    return effect;
  }

  private showButtons(): void {
    this.buttons(this.decisions.buttons(REVEAL_LABEL));
  }

  /** Process [index] has exited (criterion 7). */
  exited(index: number): void {
    this.announced.exited(index);
  }

  /**
   * Ends the run's reports: decides what its end opens and notifies (criteria 14, 21). Returns the output lines of
   * criterion 8, each with the workspace folder of its report; {@link close} then records the run.
   */
  end(cancelled: boolean): readonly { readonly folder: string; readonly text: string }[] {
    const written = this.announced.written();
    const decided = this.decisions.end(cancelled, written, this.announced.announcedPaths());
    this.showButtons();
    this.ending = { cancelled, written, decided };
    return decided.lines;
  }

  /**
   * Records the ended run: `tests.txt` from the location [testKeys] of the tests that started, then `run.json` with what
   * {@link recording} gathered (S7 criteria 3, 4); then opens and notifies as {@link end} decided.
   */
  close(testKeys: readonly string[]): void {
    if (this.ending === undefined) {
      return;
    }
    const { cancelled, written, decided } = this.ending;
    this.ending = undefined;
    this.recording.writeTests(testKeys);
    const summary = this.recording.summary();
    const actions = this.ended(this.folder.id, written, (report) => this.decisions.nameNumber(report), cancelled, summary);
    for (const { report, how } of decided.open) {
      void actions.open(report, how);
    }
    if (decided.notify) {
      void vscode.window.showInformationMessage('Testo report is ready.', 'Open Report').then((choice) => {
        if (choice !== undefined) {
          void actions.openOneOf();
        }
      });
    }
  }
}

/** The name of the workspace folder at [folderPath], as `run.json` and the location keys use it. */
function folderName(folderPath: string): string {
  return vscode.workspace.getWorkspaceFolder(vscode.Uri.file(folderPath))?.name ?? path.basename(folderPath);
}

/** The label VS Code gives `revealFileInOS` here. */
const REVEAL_LABEL = revealLabel(process.platform);

