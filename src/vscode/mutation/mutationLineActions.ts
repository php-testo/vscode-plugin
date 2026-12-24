import * as vscode from 'vscode';
import type { Parser } from 'web-tree-sitter';
import { mutantContext } from '../../testo/infection/apply';
import { lineActions, type LineAction } from '../../testo/infection/editorMarks';
import { ignoreInsertion } from '../../testo/infection/ignore';
import type { Mutant } from '../../testo/infection/model';
import { isRunning } from '../../testo/infection/shownRun';
import type { MutationEdits } from './mutationEdits';
import type { MutationMarks } from './mutationMarks';
import type { MutationReruns } from './mutationReruns';
import { MUTATIONS_VIEW_ID, type MutationsView } from './mutationsView';

const COMMANDS = ['testo.mutations.revealMutant', 'testo.mutations.rerunLine', 'testo.mutations.applyMutant', 'testo.mutations.ignoreMutant'];
const CODE_ACTION_KIND = vscode.CodeActionKind.QuickFix.append('testo.mutation');

/** The hover and Code Actions of a marked line, and the commands they run (spec S9, criterion 24). */
export class MutationLineActions implements vscode.HoverProvider, vscode.CodeActionProvider {
  constructor(
    private readonly marks: MutationMarks,
    private readonly view: MutationsView,
    /** Shows the kept run in a folder in the view; false when it cannot be read. */
    private readonly show: (dir: string) => boolean,
    private readonly reruns: MutationReruns,
    private readonly edits: MutationEdits,
    private readonly parser: Parser,
  ) {}

  register(): vscode.Disposable[] {
    const selector: vscode.DocumentSelector = { scheme: 'file', language: 'php' };
    return [
      vscode.languages.registerHoverProvider(selector, this),
      vscode.languages.registerCodeActionsProvider(selector, this, { providedCodeActionKinds: [CODE_ACTION_KIND] }),
      vscode.commands.registerCommand('testo.mutations.revealMutant', (dir: string, nodeId: string) => this.reveal(dir, nodeId)),
      vscode.commands.registerCommand('testo.mutations.rerunLine', (dir: string, nodeIds: readonly string[]) => this.withMutants(dir, nodeIds, (mutants) => this.rerun(mutants))),
      vscode.commands.registerCommand('testo.mutations.applyMutant', (dir: string, nodeId: string) => this.withMutants(dir, [nodeId], ([mutant]) => this.edits.edit(mutant, 'apply'))),
      vscode.commands.registerCommand('testo.mutations.ignoreMutant', (dir: string, nodeId: string) => this.withMutants(dir, [nodeId], ([mutant]) => this.edits.ignore(mutant))),
    ];
  }

  provideHover(document: vscode.TextDocument, position: vscode.Position): vscode.Hover | undefined {
    const line = this.actionsAt(document, position.line);
    if (line === undefined) {
      return undefined;
    }
    const link = (action: LineAction): string => `[${escape(action.title)}](command:${action.command}?${encodeURIComponent(JSON.stringify(action.arguments))})`;
    const text = new vscode.MarkdownString(`**${line.title}**\n\n${line.actions.map((action) => `- ${link(action)}`).join('\n')}`);
    text.isTrusted = { enabledCommands: COMMANDS };
    return new vscode.Hover(text, document.lineAt(position.line).range);
  }

  provideCodeActions(document: vscode.TextDocument, range: vscode.Range | vscode.Selection): vscode.CodeAction[] {
    return (this.actionsAt(document, range.start.line)?.actions ?? []).map((action) => {
      const codeAction = new vscode.CodeAction(action.title, CODE_ACTION_KIND);
      codeAction.command = { title: action.title, command: action.command, arguments: [...action.arguments] };
      return codeAction;
    });
  }

  private actionsAt(document: vscode.TextDocument, line: number): ReturnType<typeof lineActions> | undefined {
    const marked = document.uri.scheme === 'file' ? this.marks.mutantsAt(document.uri.fsPath, line) : undefined;
    if (marked === undefined) {
      return undefined;
    }
    const single = marked.mutants.length === 1 ? marked.mutants[0] : undefined;
    const text = document.getText();
    const apply = single !== undefined && mutantContext(text, single) === 'testoMutant.apply';
    const insertion = apply ? ignoreInsertion(text, single, this.parser) : undefined;
    return lineActions(marked.run.dir, line, marked.mutants, { apply, ignore: insertion !== undefined && insertion !== 'ignored', rerun: !isRunning(marked.run) });
  }

  private async reveal(dir: string, nodeId: string): Promise<void> {
    await this.withMutants(dir, [nodeId], async ([mutant]) => {
      await vscode.commands.executeCommand(`${MUTATIONS_VIEW_ID}.focus`);
      if (!(await this.view.reveal(mutant))) {
        void vscode.window.showInformationMessage('The Mutations view filters this mutant out.');
      }
    });
  }

  private async rerun(mutants: readonly Mutant[]): Promise<void> {
    await vscode.commands.executeCommand(`${MUTATIONS_VIEW_ID}.focus`);
    await this.reruns.rerun(mutants);
  }

  /** Shows the run in [dir] in the view, as the view's own actions work on the shown run, then runs [act] on the mutants of [nodeIds]. */
  private async withMutants(dir: string, nodeIds: readonly string[], act: (mutants: [Mutant, ...Mutant[]]) => Promise<unknown>): Promise<void> {
    if (this.view.shown?.dir !== dir && !this.show(dir)) {
      return;
    }
    const wanted = new Set(nodeIds);
    const mutants = this.view.shown?.run.mutants.filter((mutant) => wanted.has(mutant.nodeId)) ?? [];
    const [first, ...rest] = mutants;
    if (first !== undefined) {
      await act([first, ...rest]);
    }
  }
}

/** A Markdown link text with its brackets and backslashes escaped. */
function escape(text: string): string {
  return text.replace(/[\\[\]]/g, (char) => `\\${char}`);
}
