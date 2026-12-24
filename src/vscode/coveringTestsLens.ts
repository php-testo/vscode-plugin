import { stat } from 'node:fs/promises';
import * as vscode from 'vscode';
import type { Parser } from 'web-tree-sitter';
import { callableLines, CoveringTestsByFile, lensesOf, lensTitle, pickEntries } from '../coverage/coveringLens';
import { readDeclarations } from '../discovery/declarations';

const COMMAND = 'testo.coveringTests';

/** The covering tests of each line of the files one coverage run reported. */
export interface ReportedTests {
  readonly path: string;
  readonly tests: ReadonlyMap<number, readonly vscode.TestItem[]>;
}

/** The «N covering tests» lens above methods and functions (criteria 19, 20). */
export class CoveringTestsLens implements vscode.CodeLensProvider {
  private readonly byFile = new CoveringTestsByFile<vscode.TestRun, vscode.TestItem>();
  private readonly changed = new vscode.EventEmitter<void>();
  readonly onDidChangeCodeLenses = this.changed.event;

  constructor(private readonly parser: Parser) {}

  /** [run] added coverage with per-test data for [files]; the data goes when VS Code disposes the run. */
  async record(run: vscode.TestRun, files: readonly ReportedTests[]): Promise<void> {
    const stamped = await Promise.all(files.map(async (file) => ({ ...file, stamp: await modifiedAt(file.path) })));
    this.byFile.record(
      run,
      stamped.flatMap((file) => (file.stamp === undefined ? [] : [{ ...file, stamp: file.stamp }])),
    );
    run.onDidDispose(() => {
      this.byFile.forget(run);
      this.changed.fire();
    });
    this.changed.fire();
  }

  async provideCodeLenses(document: vscode.TextDocument): Promise<vscode.CodeLens[]> {
    if (document.isDirty) {
      return [];
    }
    const tests = this.byFile.get(document.uri.fsPath, await modifiedAt(document.uri.fsPath));
    if (tests === undefined) {
      return [];
    }
    return lensesOf(callableLines(readDeclarations(document.getText(), this.parser)), tests).map(
      (lens) =>
        new vscode.CodeLens(new vscode.Range(lens.line, 0, lens.line, 0), {
          title: lensTitle(lens.tests.length),
          command: COMMAND,
          arguments: [lens.tests.map((test) => test.id)],
        }),
    );
  }

  /** The files changed on disk: their lenses are asked for again. */
  refresh(): void {
    this.changed.fire();
  }

  dispose(): void {
    this.changed.dispose();
  }
}

/**
 * Registers [lens] for PHP files and the command its click runs, which runs tests with [coverageProfile]. The command
 * gets test ids, found again through [itemById]: an item that left the tree since is left out.
 */
export function registerCoveringTestsLens(
  lens: CoveringTestsLens,
  coverageProfile: vscode.TestRunProfile,
  itemById: (id: string) => vscode.TestItem | undefined,
): vscode.Disposable[] {
  return [
    new vscode.Disposable(() => {
      lens.dispose();
    }),
    vscode.languages.registerCodeLensProvider({ language: 'php', scheme: 'file' }, lens),
    vscode.workspace.onDidSaveTextDocument(() => {
      lens.refresh();
    }),
    vscode.commands.registerCommand(COMMAND, (ids: unknown) => {
      const tests = (Array.isArray(ids) ? ids : []).flatMap((id) => {
        const item = typeof id === 'string' ? itemById(id) : undefined;
        return item === undefined ? [] : [item];
      });
      return tests.length === 0 ? undefined : pickCoveringTest(tests, coverageProfile);
    }),
  ];
}

/** The pick list of a lens: «Run all N tests» runs them with coverage; a test opens its declaration (criterion 20). */
async function pickCoveringTest(tests: readonly vscode.TestItem[], coverageProfile: vscode.TestRunProfile): Promise<void> {
  const entries = pickEntries(tests, testLabel);
  const picked = await vscode.window.showQuickPick(entries, { placeHolder: lensTitle(tests.length) });
  if (picked === undefined) {
    return;
  }
  if ('run' in picked) {
    const cancellation = new vscode.CancellationTokenSource();
    try {
      await coverageProfile.runHandler(new vscode.TestRunRequest([...picked.run], undefined, coverageProfile), cancellation.token);
    } finally {
      cancellation.dispose();
    }
  } else if (picked.open.uri !== undefined) {
    const range = picked.open.range;
    await vscode.window.showTextDocument(picked.open.uri, range === undefined ? {} : { selection: new vscode.Range(range.start, range.start) });
  }
}

/** `Class::method` for a method item, the name for a function item. */
function testLabel(test: vscode.TestItem): string {
  return test.parent?.parent === undefined ? test.label : `${test.parent.label}::${test.label}`;
}

function modifiedAt(path: string): Promise<number | undefined> {
  return stat(path).then(
    (stats) => stats.mtimeMs,
    () => undefined,
  );
}
