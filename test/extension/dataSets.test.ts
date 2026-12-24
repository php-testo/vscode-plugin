import * as assert from 'node:assert/strict';
import * as vscode from 'vscode';
import type { TestoExtensionApi } from '../../src/extension';
import { activateTesto, child, labels, recordOutcomes } from './testItems';

describe('Testo data sets in the Test Explorer', () => {
  let api: TestoExtensionApi;

  before(async () => {
    api = await activateTesto();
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
