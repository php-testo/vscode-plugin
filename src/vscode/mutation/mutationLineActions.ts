import * as vscode from 'vscode';
import type { Parser } from 'web-tree-sitter';
import { mutantContext } from '../../testo/infection/apply';
import { lineActions, lineOfMenuArgument, type LineAction } from '../../testo/infection/editorMarks';
import { ignoreInsertion } from '../../testo/infection/ignore';
import type { Mutant } from '../../testo/infection/model';
import { canRerun } from '../../testo/infection/shownRun';
import type { MutationEdits } from './mutationEdits';
import type { MutationMarks } from './mutationMarks';
import type { MutationReruns } from './mutationReruns';
import { MUTATIONS_VIEW_ID, type MutationsView } from './mutationsView';

const COMMANDS = ['testo.mutations.revealMutant', 'testo.mutations.rerunLine', 'testo.mutations.applyMutant', 'testo.mutations.ignoreMutant'];
const CODE_ACTION_KIND = vscode.CodeActionKind.QuickFix.append('testo.mutation');

/**
 * The hover, Code Actions and line-number menu of a marked line, and the commands they run (spec S9, criterion 24;
 * spec S18, criterion 10).
 */
export class MutationLineActions implements vscode.HoverProvider, vscode.CodeActionProvider {
  private lastEdits: { readonly uri: string; readonly version: number; readonly mutant: Mutant; readonly apply: boolean; readonly ignore: boolean } | undefined;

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
      vscode.commands.registerCommand('testo.mutations.lineMutants', (argument: unknown) => this.pickOnLine(argument)),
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
    const { apply, ignore } = single === undefined ? { apply: false, ignore: false } : this.editsOf(document, single);
    return lineActions(marked.run.dir, line, marked.mutants, { apply, ignore, rerun: canRerun(marked.run, this.view.rerunState(marked.run.dir).rerunning) });
  }

  /**
   * Whether [mutant] can be applied and ignored in [document], worked out once per version of it: VS Code asks for Code
   * Actions on every move of the cursor, and Ignore parses the whole file.
   */
  private editsOf(document: vscode.TextDocument, mutant: Mutant): { readonly apply: boolean; readonly ignore: boolean } {
    const memo = this.lastEdits;
    if (memo?.uri === document.uri.toString() && memo.version === document.version && memo.mutant === mutant) {
      return memo;
    }
    const text = document.getText();
    const apply = mutantContext(text, mutant) === 'testoMutant.apply';
    const insertion = apply ? ignoreInsertion(text, mutant, this.parser) : undefined;
    this.lastEdits = { uri: document.uri.toString(), version: document.version, mutant, apply, ignore: insertion !== undefined && insertion !== 'ignored' };
    return this.lastEdits;
  }

  /** «Mutants on This Line…»: the entries of the hover in a Quick Pick, for the line-number menu's `{ lineNumber, uri }`. */
  private async pickOnLine(argument: unknown): Promise<void> {
    const line = lineOfMenuArgument(argument);
    const uri = typeof argument === 'object' && argument !== null && 'uri' in argument && argument.uri instanceof vscode.Uri ? argument.uri : undefined;
    const document = uri === undefined ? undefined : vscode.workspace.textDocuments.find((each) => each.uri.toString() === uri.toString());
    const marked = line === undefined || document === undefined ? undefined : this.actionsAt(document, line);
    if (marked === undefined) {
      return;
    }
    const picked = await vscode.window.showQuickPick(marked.actions.map((action) => ({ label: action.title, action })), { title: marked.title });
    if (picked !== undefined) {
      await vscode.commands.executeCommand(picked.action.command, ...picked.action.arguments);
    }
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
