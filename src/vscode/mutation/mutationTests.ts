import * as vscode from 'vscode';
import { openTestItem, runWithProfile } from '../profileRuns';
import { keyOfCoveringName } from '../../coverage/perTest';
import { mutationIds, testsMenu, type TestsMenuEntry } from '../../testo/infection/mutantActions';
import type { Mutant } from '../../testo/infection/model';
import type { MutationViewRow } from '../../testo/infection/view';
import type { MutationsView } from './mutationsView';

type Pick = vscode.QuickPickItem & { readonly entry?: TestsMenuEntry<vscode.TestItem> };

/** «Tests» and «Copy Mutation ID» of a mutant in the Mutations view (spec S9, criterion 22). */
export class MutationTests {
  constructor(
    private readonly view: MutationsView,
    /** Runs the covering tests: with coverage, as IDEA does (`K:coverage/perTest/TestoCoveringTestsLauncher.kt:24`). */
    private readonly coverageProfile: vscode.TestRunProfile,
    /** The method and function items of Test Explorer, by covering-test key (`perTest.ts` `keyOfItem`). */
    private readonly itemsByKey: () => ReadonlyMap<string, vscode.TestItem>,
  ) {}

  register(): vscode.Disposable[] {
    return [
      vscode.commands.registerCommand('testo.mutations.tests', (row?: MutationViewRow) =>
        row?.kind === 'mutant' ? this.pickTest(row.mutant) : undefined,
      ),
      vscode.commands.registerCommand('testo.mutations.copyId', (row?: MutationViewRow, rows?: readonly MutationViewRow[]) =>
        this.copyIds(rows ?? (row === undefined ? [] : [row])),
      ),
    ];
  }

  /** Copies the hashes of the chosen mutant rows, one per line; nothing without one. */
  async copyIds(rows: readonly MutationViewRow[]): Promise<void> {
    const ids = mutationIds(rows.flatMap((row): Mutant[] => (row.kind === 'mutant' ? [row.mutant] : [])));
    if (ids !== '') {
      await vscode.env.clipboard.writeText(ids);
    }
  }

  /** The «Tests» list of [mutant]: a test opens its declaration, «Run Covering Tests (N)» runs them in Test Explorer. */
  async pickTest(mutant: Mutant): Promise<void> {
    const items = this.itemsByKey();
    const entries = testsMenu(this.view.testsOf(mutant), (test) => {
      const key = keyOfCoveringName(`${test.fqcn}::${test.method}`);
      return key === undefined ? undefined : items.get(key);
    });
    const picked = await vscode.window.showQuickPick(entries.map(pickOf), { title: 'Tests' });
    const entry = picked?.entry;
    if (entry?.kind === 'run') {
      await this.run(entry.items);
    } else if (entry?.kind === 'test' && entry.item !== undefined) {
      await openTestItem(entry.item);
    }
  }

  private async run(tests: readonly vscode.TestItem[]): Promise<void> {
    if (tests.length === 0) {
      void vscode.window.showInformationMessage('None of the covering tests is in Test Explorer.');
      return;
    }
    // An applied mutant is in an unsaved editor: the tests read the files on disk (#508 review, point 8).
    await vscode.workspace.saveAll(false);
    await runWithProfile(this.coverageProfile, tests);
  }
}

function pickOf(entry: TestsMenuEntry<vscode.TestItem>): Pick {
  switch (entry.kind) {
    case 'separator':
      return { label: entry.label, kind: vscode.QuickPickItemKind.Separator };
    case 'test':
      return { label: `$(symbol-method) ${entry.label}`, ...(entry.item === undefined ? { description: 'not in Test Explorer' } : {}), entry };
    case 'run':
      return { label: `$(run-all) ${entry.label}`, entry };
    case 'none':
      return { label: entry.label };
  }
}
