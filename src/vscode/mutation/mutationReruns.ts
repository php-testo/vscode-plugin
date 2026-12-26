import * as vscode from 'vscode';
import { ActiveReruns } from '../../testo/infection/activeReruns';
import type { Mutant } from '../../testo/infection/model';
import { mutantsUnder, processOfMutationDir, rerunNotice, rerunProgress } from '../../testo/infection/rerun';
import type { MutantRerun } from '../../testo/infection/rerunLaunch';
import { canRerun } from '../../testo/infection/shownRun';
import type { MutationViewRow } from '../../testo/infection/view';
import type { MutationsView } from './mutationsView';
import type { MutationStarter } from './mutationStarter';

/** Rerun, Rerun Escaped and Rerun Mutation Testing of the Mutations view (spec S9, criteria 18, 19). */
export class MutationReruns {
  /** The rerun of each kept run, by its folder: one at a time, kept while an unconfirmed stop holds its process. */
  private readonly active = new ActiveReruns<MutantRerun>();

  constructor(
    private readonly view: MutationsView,
    private readonly starter: MutationStarter,
  ) {
    view.rerunState = (dir) => this.active.state(dir);
  }

  register(): vscode.Disposable[] {
    return [
      vscode.commands.registerCommand('testo.mutations.rerun', (row?: MutationViewRow, rows?: readonly MutationViewRow[]) =>
        this.rerunRows(rows ?? (row === undefined ? [] : [row])),
      ),
      vscode.commands.registerCommand('testo.mutations.rerunEscaped', () =>
        this.rerun(this.view.shown?.run.mutants.filter((mutant) => mutant.status === 'escaped') ?? []),
      ),
      vscode.commands.registerCommand('testo.mutations.rerunMutationTesting', () => this.restart()),
    ];
  }

  /** Stops the rerun of the kept run in [dir], or tries again after an unconfirmed stop; false when there is none. */
  stop(dir: string): boolean {
    return this.active.stop(dir);
  }

  /** The mutants of the chosen rows, and of the rows under them as the view shows them. */
  rerunRows(rows: readonly MutationViewRow[]): Promise<void> {
    return this.rerun(mutantsUnder(rows, (row) => this.view.runRows(row)));
  }

  /**
   * Reruns the finished [targets] of the shown run. Not while Infection mutates it or its stop is unconfirmed (criterion
   * 9), nor while another rerun of it goes on.
   */
  async rerun(targets: readonly Mutant[]): Promise<void> {
    const shown = this.view.shown;
    const finished = targets.filter((mutant) => mutant.finished);
    if (shown === undefined || !canRerun(shown, this.active.has(shown.dir)) || finished.length === 0) {
      return;
    }
    let report: () => void = () => undefined;
    const started = await this.starter.rerun(shown.dir, shown.run, finished, () => {
      report();
      this.view.refresh();
    });
    if (started === undefined) {
      return;
    }
    const { rerun, title, lingering } = started;
    const progressText = rerunProgress(finished, title);
    this.active.start(shown.dir, rerun, new Set(finished.map((mutant) => mutant.nodeId)));
    this.view.refresh();
    void rerun.released.then(() => {
      this.active.released(shown.dir, rerun);
      this.view.refresh();
    });
    void vscode.window.withProgress(
      { location: vscode.ProgressLocation.Notification, title: progressText.title, cancellable: true },
      (progress, token) => {
        report = () => {
          progress.report({ message: progressText.message() });
        };
        report();
        const cancel = token.onCancellationRequested(() => {
          void rerun.stop();
        });
        return rerun.finished.then(() => undefined, () => undefined).finally(() => {
          cancel.dispose();
        });
      },
    );
    try {
      const result = await rerun.finished;
      const notice = rerunNotice({ ...result, title, ...(lingering === undefined ? {} : { lingering }) });
      const show = notice.severity === 'error' ? vscode.window.showErrorMessage : notice.severity === 'warning' ? vscode.window.showWarningMessage : vscode.window.showInformationMessage;
      void show(notice.text);
    } finally {
      this.active.end(shown.dir, rerun);
      this.view.refresh();
    }
  }

  /**
   * «Rerun Mutation Testing» (criterion 19): a new mutation run of the process of the run in [dir], the shown one by
   * default, with the settings of now.
   */
  async restart(dir: string | undefined = this.view.shown?.dir): Promise<string | undefined> {
    const at = dir === undefined ? undefined : processOfMutationDir(dir);
    return at === undefined ? undefined : this.starter.restart(at.runFolder, at.processIndex);
  }
}
