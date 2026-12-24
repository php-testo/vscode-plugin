import * as vscode from 'vscode';
import type { Parser } from 'web-tree-sitter';
import { mutantEdit } from '../../testo/infection/apply';
import { ignoreInsertion } from '../../testo/infection/ignore';
import type { Mutant } from '../../testo/infection/model';
import type { MutationViewRow } from '../../testo/infection/view';
import type { MutationsView } from './mutationsView';

/** Apply, Revert and Ignore of a mutant in the Mutations view (spec S9, criteria 20, 21). */
export class MutationEdits {
  constructor(
    private readonly view: MutationsView,
    /** A mutant's file on the host; undefined outside the workspace folders. */
    private readonly localPath: (mutant: Mutant) => string | undefined,
    private readonly parser: Parser,
  ) {}

  register(): vscode.Disposable[] {
    const mutantOf = (row?: MutationViewRow): Mutant | undefined => (row?.kind === 'mutant' ? row.mutant : undefined);
    return [
      vscode.commands.registerCommand('testo.mutations.apply', (row?: MutationViewRow) => this.edit(mutantOf(row), 'apply')),
      vscode.commands.registerCommand('testo.mutations.revert', (row?: MutationViewRow) => this.edit(mutantOf(row), 'revert')),
      vscode.commands.registerCommand('testo.mutations.ignore', (row?: MutationViewRow) => this.ignore(mutantOf(row))),
    ];
  }

  /** Writes [mutant] into its file or takes it out, as one undoable edit, and reveals its line; false when not possible. */
  async edit(mutant: Mutant | undefined, direction: 'apply' | 'revert'): Promise<boolean> {
    const local = mutant === undefined ? undefined : this.localPath(mutant);
    if (mutant === undefined || local === undefined) {
      return false;
    }
    const document = await vscode.workspace.openTextDocument(vscode.Uri.file(local));
    const edit = mutantEdit(document.getText(), mutant, direction);
    if (edit === undefined) {
      return false;
    }
    const change = new vscode.WorkspaceEdit();
    change.replace(document.uri, new vscode.Range(document.positionAt(edit.start), document.positionAt(edit.end)), edit.replacement);
    if (!(await vscode.workspace.applyEdit(change))) {
      return false;
    }
    const position = new vscode.Position(edit.line - 1, 0);
    await vscode.window.showTextDocument(document, { selection: new vscode.Range(position, position) });
    this.view.refresh();
    return true;
  }

  /** Puts `// @infection-ignore-all` above [mutant]'s statement as one undoable edit; false when not possible. */
  async ignore(mutant: Mutant | undefined): Promise<boolean> {
    const local = mutant === undefined ? undefined : this.localPath(mutant);
    if (mutant === undefined || local === undefined) {
      return false;
    }
    const document = await vscode.workspace.openTextDocument(vscode.Uri.file(local));
    const insertion = ignoreInsertion(document.getText(), mutant, this.parser);
    if (insertion === 'ignored') {
      void vscode.window.showInformationMessage('This statement is already ignored: a comment above it holds @infection-ignore-all.');
      return false;
    }
    if (insertion === undefined) {
      return false;
    }
    const change = new vscode.WorkspaceEdit();
    change.insert(document.uri, document.positionAt(insertion.offset), insertion.text);
    if (!(await vscode.workspace.applyEdit(change))) {
      return false;
    }
    const position = new vscode.Position(insertion.line, insertion.column);
    await vscode.window.showTextDocument(document, { selection: new vscode.Range(position, position) });
    this.view.refresh();
    return true;
  }
}
