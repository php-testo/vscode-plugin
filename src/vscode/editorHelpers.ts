import * as vscode from 'vscode';
import type { Parser } from 'web-tree-sitter';
import { attributeMethodsAt, methodDefinitionAt } from '../discovery/attributeMethods';
import { groupCompletionAt } from '../discovery/groupCompletion';
import type { SymbolTable } from '../discovery/symbols';
import type { DiscoveryRules } from '../discovery/testoRules';
import { generateTestMethod, type Insertion } from '../testo/generateTestMethod';
import { testoCompletions } from '../testo/testoCompletion';

const PHP_FILES: vscode.DocumentSelector = [
  { language: 'php', scheme: 'file' },
  { language: 'php', scheme: 'untitled' },
];

/** The kind of «Generate Testo Test Method»: a Source action, as IDEA's Generate menu, so no lightbulb (criterion 9). */
export const GENERATE_TEST_METHOD_KIND = vscode.CodeActionKind.Source.append('testo.generateTestMethod');

/**
 * The snippets `test`, `data`, `bench` and «Generate Testo Test Method» in PHP documents (spec S8, criteria 2–5, 9),
 * judged by the rules of each file's suite; [rulesFor] gives undefined outside every suite. Inside `#[Group('…')]`, the
 * group names [groupsFor] gives for a document (spec S20, criteria 10–12). Inside the method string of `#[Covers]`, the
 * methods of its class in [symbols], and Go to Definition on one (spec S24, criteria 1–3).
 */
export function registerEditorHelpers(
  parser: Parser,
  rulesFor: (path: string) => DiscoveryRules | undefined,
  groupsFor: (document: vscode.TextDocument) => readonly string[],
  symbols: () => SymbolTable,
): vscode.Disposable[] {
  const rulesOf = (document: vscode.TextDocument): DiscoveryRules => (document.isUntitled ? undefined : rulesFor(document.uri.fsPath)) ?? {};
  return [
    vscode.languages.registerCompletionItemProvider(PHP_FILES, {
      provideCompletionItems: (document, position) =>
        testoCompletions(document.uri.fsPath, document.getText(), document.offsetAt(position), parser, rulesOf(document)).map((completion) => {
          const item = new vscode.CompletionItem({ label: completion.label, description: completion.description }, vscode.CompletionItemKind.Snippet);
          item.insertText = new vscode.SnippetString(completion.snippet);
          if (completion.use !== undefined) {
            item.additionalTextEdits = [insertion(document, completion.use)];
          }
          return item;
        }),
    }),
    vscode.languages.registerCompletionItemProvider(PHP_FILES, { provideCompletionItems: (document, position) => groupItems(document, position, parser, groupsFor) }, "'", '"'),
    vscode.languages.registerCompletionItemProvider(PHP_FILES, { provideCompletionItems: (document, position) => methodItems(document, position, parser, symbols()) }, "'", '"'),
    vscode.languages.registerDefinitionProvider(PHP_FILES, {
      provideDefinition: (document, position) => {
        const method = methodDefinitionAt(document.getText(), document.offsetAt(position), parser, symbols());
        return method === undefined ? undefined : new vscode.Location(vscode.Uri.file(method.file), new vscode.Position(method.line, method.column));
      },
    }),
    vscode.languages.registerCodeActionsProvider(
      PHP_FILES,
      {
        provideCodeActions: (document, range) => {
          const generated = generateTestMethod(document.getText(), document.offsetAt(range.start), parser, indentUnit(document), rulesOf(document));
          if (generated === undefined) {
            return [];
          }
          const action = new vscode.CodeAction('Generate Testo Test Method', GENERATE_TEST_METHOD_KIND);
          const { offset, length, text } = generated.method;
          const replaced = new vscode.Range(document.positionAt(offset), document.positionAt(offset + length));
          const method = new vscode.SnippetTextEdit(replaced, new vscode.SnippetString(text));
          // The text is indented already; VS Code would add the anchor line's indentation once more.
          method.keepWhitespace = true;
          const edits: (vscode.TextEdit | vscode.SnippetTextEdit)[] = [method];
          if (generated.use !== undefined) {
            edits.push(insertion(document, generated.use));
          }
          action.edit = new vscode.WorkspaceEdit();
          action.edit.set(document.uri, edits);
          return [action];
        },
      },
      { providedCodeActionKinds: [GENERATE_TEST_METHOD_KIND] },
    ),
  ];
}

function groupItems(document: vscode.TextDocument, position: vscode.Position, parser: Parser, groupsFor: (document: vscode.TextDocument) => readonly string[]): vscode.CompletionItem[] {
  const found = groupCompletionAt(document.getText(), document.offsetAt(position), parser, groupsFor(document));
  if (found === undefined) {
    return [];
  }
  const range = new vscode.Range(document.positionAt(found.replace.start), document.positionAt(found.replace.end));
  if (!range.isSingleLine) {
    return [];
  }
  return found.names.map((name) => {
    const item = new vscode.CompletionItem({ label: name, description: 'Testo group' }, vscode.CompletionItemKind.Value);
    item.range = range;
    return item;
  });
}

function methodItems(document: vscode.TextDocument, position: vscode.Position, parser: Parser, symbols: SymbolTable): vscode.CompletionItem[] {
  const found = attributeMethodsAt(document.getText(), document.offsetAt(position), parser, symbols);
  if (found === undefined) {
    return [];
  }
  const range = new vscode.Range(document.positionAt(found.replace.start), document.positionAt(found.replace.end));
  if (!range.isSingleLine) {
    return [];
  }
  return found.methods.map((method) => {
    const item = new vscode.CompletionItem({ label: method.name, description: 'method' }, vscode.CompletionItemKind.Method);
    item.range = range;
    return item;
  });
}

function insertion(document: vscode.TextDocument, change: Insertion): vscode.TextEdit {
  return vscode.TextEdit.insert(document.positionAt(change.offset), change.text);
}

/** One level of indentation as the document's editor writes it; four spaces when no editor shows it. */
function indentUnit(document: vscode.TextDocument): string {
  const options = vscode.window.visibleTextEditors.find((editor) => editor.document === document)?.options;
  if (options?.insertSpaces === false) {
    return '\t';
  }
  return ' '.repeat(typeof options?.tabSize === 'number' ? options.tabSize : 4);
}
