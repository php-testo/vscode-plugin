import * as assert from 'node:assert/strict';
import * as vscode from 'vscode';
import type { TestoExtensionApi } from '../../src/extension';

function labels(collection: vscode.TestItemCollection): string[] {
  const result: string[] = [];
  collection.forEach((item) => {
    result.push(item.label);
  });
  return result.sort();
}

function child(collection: vscode.TestItemCollection, label: string): vscode.TestItem {
  let found: vscode.TestItem | undefined;
  collection.forEach((item) => {
    if (item.label === label) {
      found = item;
    }
  });
  assert.ok(found, `no item ${label} among ${labels(collection).join(', ')}`);
  return found;
}

/** The outcomes the next runs of [controller] report, by item label. */
function recordOutcomes(controller: vscode.TestController): Map<string, string> {
  const outcomes = new Map<string, string>();
  const createTestRun = controller.createTestRun.bind(controller);
  controller.createTestRun = (request, name, persist) => {
    const run = createTestRun(request, name, persist);
    return new Proxy(run, {
      get(target, property, receiver) {
        const original: unknown = Reflect.get(target, property, receiver);
        if (typeof original !== 'function') {
          return original;
        }
        return (...args: unknown[]) => {
          if (property === 'passed' || property === 'skipped' || property === 'failed' || property === 'errored') {
            outcomes.set((args[0] as vscode.TestItem).label, property);
          }
          return (original as (...values: unknown[]) => unknown).apply(target, args);
        };
      },
    });
  };
  return outcomes;
}

describe('Testo data sets in the Test Explorer', () => {
  let api: TestoExtensionApi;

  before(async () => {
    const php = process.env['TESTO_PHP'];
    if (php !== undefined && php !== '') {
      await vscode.workspace.getConfiguration('testo').update('php', php, vscode.ConfigurationTarget.Global);
    }
    const extension = vscode.extensions.getExtension<TestoExtensionApi>('xepozz.testo-vscode');
    assert.ok(extension, 'the extension is installed');
    api = await extension.activate();
    await api.discovered;
  });

  // S2 exit check S2.1: a data set item runs only its data set, a provider's or an inline test's.
  it('runs one data set alone', async function () {
    this.timeout(120000);
    const providerFile = child(api.controller.items, 'tests/DataProviderTest.php');
    const doubles = child(child(providerFile.children, 'DataProviderTest').children, 'doubles');
    const sum = child(child(api.controller.items, 'src/math.php').children, 'sum');
    await api.run(new vscode.TestRunRequest([doubles, sum]));
    assert.deepEqual(labels(doubles.children), ['Dataset #0 [one]', 'Dataset #1 [two]'], 'results make the data set items');

    const outcomes = recordOutcomes(api.controller);
    await api.run(new vscode.TestRunRequest([child(doubles.children, 'Dataset #1 [two]'), child(sum.children, 'Dataset #1 [1]')]));
    assert.deepEqual(
      [...outcomes.entries()].sort(),
      [
        ['Dataset #1 [1]', 'passed'],
        ['Dataset #1 [two]', 'passed'],
      ],
      'only the two chosen data sets run',
    );
    assert.deepEqual(labels(doubles.children), ['Dataset #0 [one]', 'Dataset #1 [two]'], 'the other data set item stays');
  });
});
