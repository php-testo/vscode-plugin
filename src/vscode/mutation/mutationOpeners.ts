import * as vscode from 'vscode';
import { mutantDiff } from '../../testo/infection/diff';
import type { Mutant } from '../../testo/infection/model';
import { mutantColumn, mutantLine } from '../../testo/infection/mutantLine';
import { listOpenMode, RowClicks } from '../../testo/infection/rowClicks';
import type { MutationViewRow } from '../../testo/infection/view';
import type { MutationDocuments } from './mutationDocuments';
import { isSetupRow } from './mutationSetup';
import type { MutationsView } from './mutationsView';

/** The command a mutant row of «Mutations» runs on each click. */
export const ROW_CLICK_COMMAND = 'testo.mutations.rowClick';

/** Show Diff, Show Output and Edit Source of the Mutations view (spec S9, criteria 12, 16; Q4); a row's click (S18, 7–9). */
export class MutationOpeners {
  private readonly clicks = new RowClicks(() => Date.now());

  constructor(
    private readonly view: MutationsView,
    private readonly documents: MutationDocuments,
  ) {}

  register(): vscode.Disposable[] {
    const mutant = (row?: MutationViewRow): Mutant | undefined => (row?.kind === 'mutant' ? row.mutant : undefined);
    return [
      vscode.commands.registerCommand('testo.mutations.showDiff', (row?: MutationViewRow) => {
        const each = mutant(row);
        return each === undefined ? undefined : this.showDiff(each);
      }),
      vscode.commands.registerCommand('testo.mutations.showOutput', (row?: MutationViewRow) => this.showOutput(mutant(row))),
      vscode.commands.registerCommand('testo.mutations.editSource', (row?: MutationViewRow) => {
        const each = mutant(row);
        return each === undefined ? undefined : this.editSource(each);
      }),
      // A mutant row's own command: a click only selects, a double-click opens the source (S18, criteria 7, 8).
      vscode.commands.registerCommand(ROW_CLICK_COMMAND, (row?: MutationViewRow) => {
        const each = mutant(row);
        const mode = listOpenMode(vscode.workspace.getConfiguration('workbench.list').get<unknown>('openMode'));
        return each !== undefined && this.clicks.click(each.nodeId, mode) ? this.editSource(each) : undefined;
      }),
      // Enter on the view (S18, criterion 8): the selected mutant's source.
      vscode.commands.registerCommand('testo.mutations.openSelected', () => {
        const [only, ...more] = this.view.selection;
        const each = more.length === 0 && only !== undefined && !isSetupRow(only) ? mutant(only) : undefined;
        return each === undefined ? undefined : this.editSource(each);
      }),
    ];
  }

  /** Opens the diff of [mutant] (criterion 16, Q4). */
  async showDiff(mutant: Mutant): Promise<void> {
    const name = this.view.fileName(mutant.file);
    const diff = mutantDiff(mutant, { fileName: name, text: this.view.savedContent(mutant.file)?.toString('utf8'), changed: this.view.isChanged(mutant.file) });
    if (diff === undefined) {
      void vscode.window.showInformationMessage('The code of this mutant and its test output arrive once Infection finishes');
      return;
    }
    const left = this.documents.open(`Original/${name}`, diff.original);
    const right = this.documents.open(`Mutant/${name}`, diff.mutated);
    await vscode.commands.executeCommand('vscode.diff', left, right, diff.title, { preview: true, preserveFocus: true });
  }

  /** Opens what the tests printed over [mutant], or the run's own output, as a read-only document (criteria 12, 16). */
  async showOutput(mutant: Mutant | undefined): Promise<void> {
    const text = mutant === undefined ? this.view.shown?.run.log() : mutant.output;
    const name = mutant === undefined ? 'infection.log' : `${mutant.mutator}-${mutant.hash.slice(0, 8)}.log`;
    await vscode.window.showTextDocument(this.documents.open(name, text ?? ''), { preview: true });
  }

  /** Opens the file of [mutant] at its line (criterion 16) and the column of its offset (S18, criterion 9). */
  async editSource(mutant: Mutant): Promise<void> {
    const local = this.view.localPath(mutant.file);
    if (local === undefined) {
      void vscode.window.showWarningMessage(`${mutant.file} is not in a workspace folder, so it is not opened.`);
      return;
    }
    const saved = this.view.savedContent(mutant.file);
    const line = mutantLine(mutant, saved) ?? 0;
    const position = new vscode.Position(line, mutantColumn(mutant, saved, line));
    await vscode.window.showTextDocument(vscode.Uri.file(local), { selection: new vscode.Range(position, position) });
  }
}
