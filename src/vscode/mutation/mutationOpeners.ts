import * as vscode from 'vscode';
import { mutantDiff } from '../../testo/infection/diff';
import type { Mutant } from '../../testo/infection/model';
import { mutantLine } from '../../testo/infection/mutantLine';
import type { MutationViewRow } from '../../testo/infection/view';
import type { MutationDocuments } from './mutationDocuments';
import type { MutationsView } from './mutationsView';

/** Show Diff, Show Output and Edit Source of the Mutations view (spec S9, criteria 12, 16; Q4). */
export class MutationOpeners {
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

  /** Opens the file of [mutant] at its line (criterion 16). */
  async editSource(mutant: Mutant): Promise<void> {
    const local = this.view.localPath(mutant.file);
    if (local === undefined) {
      void vscode.window.showWarningMessage(`${mutant.file} is not in a workspace folder, so it is not opened.`);
      return;
    }
    const line = mutantLine(mutant, this.view.savedContent(mutant.file)) ?? 0;
    const position = new vscode.Position(line, 0);
    await vscode.window.showTextDocument(vscode.Uri.file(local), { selection: new vscode.Range(position, position) });
  }
}
