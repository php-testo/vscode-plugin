import * as vscode from 'vscode';
import { CopyOutcomes, runTargetsOf, type Outcome } from '../testo/abstractRuns';
import { testId, type TestLocation } from '../testo/locationHint';
import type { TestTree } from './testTree';

/** What Testo runs for [item]: an item of an abstract class runs as its copies in the subclasses (spec S2, 23). */
export function runTargets(tree: TestTree, item: vscode.TestItem, location: TestLocation): TestLocation[] {
  const childCopies = tree.childrenOf(item).flatMap((child) => tree.copiesOf(child) ?? []);
  return runTargetsOf(location, tree.copiesOf(item), [childCopies]);
}

/** Collects the outcomes of the copies of the abstract items in [items] or under them. */
export function copyOutcomes(tree: TestTree, items: readonly vscode.TestItem[]): CopyOutcomes {
  const copies = new Map<string, string[]>();
  const visit = (item: vscode.TestItem): void => {
    const own = tree.copiesOf(item);
    if (own !== undefined) {
      copies.set(item.id, own.map((copy) => testId(copy)));
    }
    tree.childrenOf(item).forEach(visit);
  };
  items.forEach(visit);
  return new CopyOutcomes(copies);
}

/** Gives each abstract item that ran the worst outcome of its copies, which Testo never reports itself (24). */
export function reportAbstract(run: vscode.TestRun, tree: TestTree, copies: CopyOutcomes): void {
  for (const [id, outcome] of copies.worst()) {
    const item = tree.itemById(id);
    if (item !== undefined) {
      report(run, item, outcome);
    }
  }
}

function report(run: vscode.TestRun, item: vscode.TestItem, outcome: Outcome): void {
  switch (outcome) {
    case 'passed':
      run.passed(item);
      return;
    case 'skipped':
      run.skipped(item);
      return;
    case 'failed':
      run.failed(item, new vscode.TestMessage('Failed in a subclass: see its result.'));
      return;
    case 'errored':
      run.errored(item, new vscode.TestMessage('Errored in a subclass: see its result.'));
  }
}
