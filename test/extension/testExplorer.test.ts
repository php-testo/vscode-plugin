import * as assert from 'node:assert/strict';
import * as vscode from 'vscode';
import type { TestoExtensionApi } from '../../src/extension';

/** What the extension reported on a run, by test item label. */
interface Reported {
  readonly started: string[];
  readonly outcomes: Map<string, string>;
  readonly messages: Map<string, vscode.TestMessage>;
}

/** Records the outcomes the extension reports, by wrapping the runs its controller creates. */
function recordRuns(controller: vscode.TestController): Reported {
  const reported: Reported = { started: [], outcomes: new Map(), messages: new Map() };
  const createTestRun = controller.createTestRun.bind(controller);
  controller.createTestRun = (request, name, persist) => {
    const run = createTestRun(request, name, persist);
    const record = (outcome: string) => (item: vscode.TestItem, message?: vscode.TestMessage | readonly vscode.TestMessage[]) => {
      reported.outcomes.set(item.label, outcome);
      const first = Array.isArray(message) ? (message[0] as vscode.TestMessage | undefined) : (message as vscode.TestMessage | undefined);
      if (first !== undefined) {
        reported.messages.set(item.label, first);
      }
    };
    return new Proxy(run, {
      get(target, property, receiver) {
        const original: unknown = Reflect.get(target, property, receiver);
        if (typeof original !== 'function') {
          return original;
        }
        return (...args: unknown[]) => {
          const item = args[0] as vscode.TestItem;
          if (property === 'started') {
            reported.started.push(item.label);
          } else if (property === 'passed' || property === 'skipped') {
            record(property)(item);
          } else if (property === 'failed' || property === 'errored') {
            record(property)(item, args[1] as vscode.TestMessage);
          }
          return (original as (...values: unknown[]) => unknown).apply(target, args);
        };
      },
    });
  };
  return reported;
}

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

describe('Testo in the Test Explorer', () => {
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

  it('shows the test files, classes, methods and functions of the workspace', () => {
    assert.deepEqual(labels(api.controller.items), ['src/math.php', 'tests/CalculatorTest.php', 'tests/functions.php']);
    const calculator = child(child(api.controller.items, 'tests/CalculatorTest.php').children, 'CalculatorTest');
    assert.deepEqual(labels(calculator.children), ['adds', 'failsOnPurpose', 'skipped']);
    const adds = child(calculator.children, 'adds');
    assert.equal(adds.range?.start.line, 13, 'the run icon sits on the method name (line 14 of the file)');
    assert.deepEqual(labels(child(api.controller.items, 'tests/functions.php').children), ['standaloneFunction']);
    assert.deepEqual(labels(child(api.controller.items, 'src/math.php').children), ['sum']);
  });

  it('runs everything and maps each result to its item', async () => {
    const reported = recordRuns(api.controller);
    await vscode.commands.executeCommand('testing.runAll');
    await waitFor(() => reported.outcomes.size >= 6, 'all results');

    assert.equal(reported.outcomes.get('adds'), 'passed');
    assert.equal(reported.outcomes.get('failsOnPurpose'), 'failed');
    assert.equal(reported.outcomes.get('skipped'), 'skipped');
    assert.equal(reported.outcomes.get('standaloneFunction'), 'passed');
    assert.equal(reported.outcomes.get('Dataset #0 [0]'), 'passed', 'a data set of an inline test becomes a child item');
    assert.equal(reported.outcomes.get('Dataset #1 [1]'), 'passed');

    const failure = reported.messages.get('failsOnPurpose');
    assert.ok(failure, 'the failure has a message');
    const text = typeof failure.message === 'string' ? failure.message : failure.message.value;
    assert.match(text, /expected `5`, got `4`/);
    assert.equal(failure.location?.range.start.line, 21, 'the failure points at the failing assertion');
    assert.ok(failure.location.uri.fsPath.endsWith('CalculatorTest.php'));
    assert.ok((failure.stackTrace?.length ?? 0) > 0, 'the failure carries its stack frames');
  });

  it('runs one test alone', async () => {
    const reported = recordRuns(api.controller);
    const calculator = child(child(api.controller.items, 'tests/CalculatorTest.php').children, 'CalculatorTest');
    const adds = child(calculator.children, 'adds');
    await api.run(new vscode.TestRunRequest([adds]));
    assert.deepEqual([...reported.outcomes.entries()], [['adds', 'passed']]);
  });
});

async function waitFor(condition: () => boolean, what: string, timeoutMs = 60000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (!condition()) {
    if (Date.now() > deadline) {
      throw new Error(`timed out waiting for ${what}`);
    }
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
}
