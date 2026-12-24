import * as assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import * as vscode from 'vscode';
import type { TestoExports, TestoExtensionApi } from '../../src/extension';

/** What a run of the Coverage profile added and wrote. */
interface Recorded {
  readonly coverage: vscode.FileCoverage[];
  readonly output: string[];
  run?: vscode.TestRun;
  /** Puts the controller's own createTestRun back. */
  readonly restore: () => void;
}

/** Records the coverage and output of the runs [controller] creates. */
function recordCoverage(controller: vscode.TestController): Recorded {
  const createTestRun = controller.createTestRun.bind(controller);
  const recorded: Recorded = {
    coverage: [],
    output: [],
    restore: () => {
      controller.createTestRun = createTestRun;
    },
  };
  controller.createTestRun = (request, name, persist) => {
    const run = createTestRun(request, name, persist);
    recorded.run = run;
    return new Proxy(run, {
      get(target, property, receiver) {
        const original: unknown = Reflect.get(target, property, receiver);
        if (typeof original !== 'function') {
          return original;
        }
        return (...args: unknown[]) => {
          if (property === 'addCoverage') {
            recorded.coverage.push(args[0] as vscode.FileCoverage);
          } else if (property === 'appendOutput') {
            recorded.output.push(String(args[0]));
          }
          return (original as (...values: unknown[]) => unknown).apply(target, args);
        };
      },
    });
  };
  return recorded;
}

function child(collection: vscode.TestItemCollection, label: string): vscode.TestItem {
  let found: vscode.TestItem | undefined;
  collection.forEach((item) => {
    if (item.label === label) {
      found = item;
    }
  });
  assert.ok(found, `no item ${label}`);
  return found;
}

describe('Testo coverage', () => {
  let api: TestoExtensionApi;
  let php: string;

  before(async () => {
    const fromEnvironment = process.env['TESTO_PHP'];
    if (fromEnvironment !== undefined && fromEnvironment !== '') {
      await vscode.workspace.getConfiguration('testo').update('php', fromEnvironment, vscode.ConfigurationTarget.Global);
    }
    php = fromEnvironment !== undefined && fromEnvironment !== '' ? fromEnvironment : 'php';
    const extension = vscode.extensions.getExtension<TestoExports>('Testo.testo-vscode');
    assert.ok(extension, 'the extension is installed');
    api = await (await extension.activate()).api;
    await api.discovered;
  });

  it('registers a Coverage profile', () => {
    assert.equal(api.coverageProfile.kind, vscode.TestRunProfileKind.Coverage);
    assert.equal(api.coverageProfile.label, 'Coverage');
    assert.ok(api.coverageProfile.loadDetailedCoverage, 'it gives detailed coverage');
  });

  it('fills the coverage of src/math.php from a run of the test that calls sum, or refuses without Xdebug', async function () {
    this.timeout(180000);
    const xdebug = /^xdebug$/im.test(spawnSync(php, ['-m'], { encoding: 'utf8' }).stdout);
    const test = child(child(api.controller.items, 'tests/MathTest.php').children, 'MathTest');
    const recorded = recordCoverage(api.controller);
    const cancellation = new vscode.CancellationTokenSource();
    try {
      await api.coverageProfile.runHandler(new vscode.TestRunRequest([test], undefined, api.coverageProfile), cancellation.token);
    } finally {
      cancellation.dispose();
      recorded.restore();
    }
    const output = recorded.output.join('');
    if (!xdebug) {
      assert.ok(output.includes(`Cannot collect coverage: Xdebug is not loaded in ${php}.`), output);
      assert.ok(!recorded.output.some((text) => text.startsWith('> ')), 'no Testo process starts');
      assert.deepEqual(recorded.coverage, []);
      return;
    }
    const files = recorded.coverage.map((coverage) => vscode.workspace.asRelativePath(coverage.uri, false)).sort();
    // Testo reports every file it loaded: tests/functions.php of the suite, not run, is listed with no executed line.
    assert.deepEqual(files, ['src/math.php', 'tests/MathTest.php', 'tests/functions.php'], output.slice(-3000));
    const math = recorded.coverage.find((coverage) => coverage.uri.path.endsWith('/src/math.php'));
    assert.ok(math && recorded.run);
    assert.deepEqual([math.statementCoverage.covered, math.statementCoverage.total], [1, 1]);
    const details = await api.coverageProfile.loadDetailedCoverage?.(recorded.run, math, new vscode.CancellationTokenSource().token);
    assert.deepEqual(
      details?.map((detail) => [detail instanceof vscode.StatementCoverage ? (detail.location as vscode.Position).line : -1, detail.executed]),
      [[12, true]],
      'the return line of sum',
    );
    // coverage-xml names the covering test: the per-test filter narrows math.php to the test that calls sum (16, 17).
    const method = child(test.children, 'sumsTwoNumbers');
    assert.deepEqual(math.includesTests?.map((item) => item.id), [method.id]);
    const fromTest = await api.coverageProfile.loadDetailedCoverageForTest?.(recorded.run, math, method, new vscode.CancellationTokenSource().token);
    assert.deepEqual(
      fromTest?.map((detail) => [detail instanceof vscode.StatementCoverage ? (detail.location as vscode.Position).line : -1, detail.executed]),
      [[12, true]],
    );
    // The lens above sum counts the test that covers it (19).
    await new Promise((resolve) => setTimeout(resolve, 500));
    const document = await vscode.workspace.openTextDocument(vscode.Uri.file(math.uri.fsPath));
    const lenses = await vscode.commands.executeCommand<vscode.CodeLens[]>('vscode.executeCodeLensProvider', document.uri);
    const covering = lenses.filter((lens) => lens.command?.command === 'testo.coveringTests');
    assert.deepEqual(
      covering.map((lens) => [lens.range.start.line, lens.command?.title, lens.command?.arguments?.[0] as string[]]),
      [[10, '1 covering test', [method.id]]],
    );
  });
});
