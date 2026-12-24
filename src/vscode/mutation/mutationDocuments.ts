import * as vscode from 'vscode';

export const MUTATION_SCHEME = 'testo-mutation';

/** How many documents stay readable; an older one opens empty. */
const KEPT = 50;

/** Read-only documents of the Mutations view: the sides of a mutant's diff and its output (spec S9, criterion 16). */
export class MutationDocuments implements vscode.TextDocumentContentProvider {
  private readonly texts = new Map<string, string>();
  private next = 0;

  register(): vscode.Disposable {
    return vscode.workspace.registerTextDocumentContentProvider(MUTATION_SCHEME, this);
  }

  /** A document holding [text]; [name] ends its path, so its extension picks the language. */
  open(name: string, text: string): vscode.Uri {
    this.next++;
    const uri = vscode.Uri.from({ scheme: MUTATION_SCHEME, path: `/${String(this.next)}/${name}` });
    this.texts.set(uri.toString(), text);
    for (const key of this.texts.keys()) {
      if (this.texts.size <= KEPT) {
        break;
      }
      this.texts.delete(key);
    }
    return uri;
  }

  provideTextDocumentContent(uri: vscode.Uri): string {
    return this.texts.get(uri.toString()) ?? '';
  }
}
