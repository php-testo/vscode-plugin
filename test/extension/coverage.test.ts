import * as assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as vscode from 'vscode';
import type { TestoExports, TestoExtensionApi } from '../../src/extension';
import { hasXdebug, testPhp, updateWorkspaceSetting, useTestPhp } from './testItems';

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
    await useTestPhp();
    php = testPhp();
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

  // S16 criterion 10: turbocov reads either paths or one @file, so a mix starts nothing; the refusal comes before any PHP probe.
  it('refuses a turbocov run whose paths mix an @file entry with a path, and starts no Testo process', async function () {
    this.timeout(60000);
    const test = child(child(api.controller.items, 'tests/MathTest.php').children, 'MathTest');
    await updateWorkspaceSetting('coverage.engine', 'turbocov');
    await updateWorkspaceSetting('coverage.turbocovPaths', ['@paths.txt', 'src']);
    const recorded = recordCoverage(api.controller);
    const cancellation = new vscode.CancellationTokenSource();
    try {
      await api.coverageProfile.runHandler(new vscode.TestRunRequest([test], undefined, api.coverageProfile), cancellation.token);
    } finally {
      cancellation.dispose();
      recorded.restore();
      await updateWorkspaceSetting('coverage.engine', undefined);
      await updateWorkspaceSetting('coverage.turbocovPaths', undefined);
    }
    const output = recorded.output.join('');
    assert.ok(
      output.includes('Cannot collect coverage: testo.coverage.turbocovPaths mixes an @file entry with other entries; turbocov reads either paths or one @file.'),
      output,
    );
    assert.ok(!recorded.output.some((text) => text.startsWith('> ')), 'no Testo process starts');
    assert.deepEqual(recorded.coverage, []);
  });

  it('fills the coverage of src/math.php from a run of the test that calls sum, or refuses without Xdebug', async function () {
    this.timeout(180000);
    const xdebug = await hasXdebug(php);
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

    // S13 criterion 2: testo.codeLens.coveringTests false hides it.
    await updateWorkspaceSetting('codeLens.coveringTests', false);
    try {
      const hidden = await vscode.commands.executeCommand<vscode.CodeLens[]>('vscode.executeCodeLensProvider', document.uri);
      assert.deepEqual(hidden.filter((lens) => lens.command?.command === 'testo.coveringTests'), []);
    } finally {
      await updateWorkspaceSetting('codeLens.coveringTests', undefined);
    }
  });

  /** Runs [command] with [args] and gives the profile and the included items of each run it created. */
  async function requestsOf(command: string, ...args: unknown[]): Promise<{ profile: vscode.TestRunProfile | undefined; include: string[] }[]> {
    const requests: { profile: vscode.TestRunProfile | undefined; include: string[] }[] = [];
    const createTestRun = api.controller.createTestRun.bind(api.controller);
    api.controller.createTestRun = (request, name, persist) => {
      requests.push({ profile: request.profile, include: (request.include ?? []).map((item) => item.id) });
      return createTestRun(request, name, persist);
    };
    try {
      await vscode.commands.executeCommand(command, ...args);
    } finally {
      api.controller.createTestRun = createTestRun;
    }
    return requests;
  }

  function workspaceUri(...parts: string[]): vscode.Uri {
    const folder = vscode.workspace.workspaceFolders?.[0];
    assert.ok(folder, 'a workspace folder is open');
    return vscode.Uri.joinPath(folder.uri, ...parts);
  }

  it('runs the file of the editor title with the Coverage profile (S13 criterion 11)', async function () {
    this.timeout(180000);
    const file = child(api.controller.items, 'tests/MathTest.php');
    const requests = await requestsOf('testo.coverageFile', workspaceUri('tests', 'MathTest.php'));
    assert.deepEqual(requests, [{ profile: api.coverageProfile, include: [file.id] }]);
  });

  it('runs the files picked in the Explorer with the Coverage profile (S13 criterion 11)', async function () {
    this.timeout(180000);
    const math = child(api.controller.items, 'tests/MathTest.php');
    const calculator = child(api.controller.items, 'tests/CalculatorTest.php');
    const picked = [workspaceUri('tests', 'MathTest.php'), workspaceUri('tests', 'CalculatorTest.php')];
    const requests = await requestsOf('testo.coveragePath', picked[0], picked);
    assert.deepEqual(requests, [{ profile: api.coverageProfile, include: [math.id, calculator.id] }]);
  });
});

describe('the Mutation profile (S9.3)', () => {
  let api: TestoExtensionApi;
  let php: string;

  before(async () => {
    await useTestPhp();
    php = testPhp();
    const extension = vscode.extensions.getExtension<TestoExports>('Testo.testo-vscode');
    assert.ok(extension, 'the extension is installed');
    api = await (await extension.activate()).api;
    await api.discovered;
  });

  it('registers a Mutation profile of the Coverage kind that is not the default (Q1)', () => {
    assert.equal(api.mutationProfile.kind, vscode.TestRunProfileKind.Coverage);
    assert.equal(api.mutationProfile.label, 'Mutation');
    assert.equal(api.mutationProfile.isDefault, false);
    assert.ok(api.mutationProfile.loadDetailedCoverage, 'it gives detailed coverage');
  });

  it('runs nothing for a selection that needs two Testo processes in one folder (criterion 1)', async () => {
    const file = child(api.controller.items, 'tests/MathTest.php');
    const method = child(child(child(api.controller.items, 'tests/CalculatorTest.php').children, 'CalculatorTest').children, 'adds');
    const recorded = recordCoverage(api.controller);
    const cancellation = new vscode.CancellationTokenSource();
    try {
      await api.mutationProfile.runHandler(new vscode.TestRunRequest([file, method], undefined, api.mutationProfile), cancellation.token);
    } finally {
      cancellation.dispose();
      recorded.restore();
    }
    const output = recorded.output.join('');
    assert.ok(output.includes('Mutation testing needs a selection that runs as one Testo process per workspace folder.'), output);
    assert.ok(!recorded.output.some((text) => text.startsWith('> ')), 'no Testo process starts');
  });

  it('writes coverage-xml and JUnit into p0 and records profile mutation, or refuses without Xdebug (criterion 1)', async function () {
    this.timeout(180000);
    const xdebug = await hasXdebug(php);
    const test = child(child(api.controller.items, 'tests/MathTest.php').children, 'MathTest');
    const recorded = recordCoverage(api.controller);
    const cancellation = new vscode.CancellationTokenSource();
    try {
      await api.mutationProfile.runHandler(new vscode.TestRunRequest([test], undefined, api.mutationProfile), cancellation.token);
    } finally {
      cancellation.dispose();
      recorded.restore();
    }
    const output = recorded.output.join('');
    if (!xdebug) {
      assert.ok(output.includes(`Cannot collect coverage: Xdebug is not loaded in ${php}.`), output);
      return;
    }
    // Any report of the run lies in its process folder p0.
    const marker = /[\\/]p0[\\/]/;
    const report = api.latestReports().find((each) => marker.test(each.path));
    assert.ok(report !== undefined, output.slice(-3000));
    const p0 = report.path.slice(0, (marker.exec(report.path)?.index ?? 0) + 3);
    assert.ok(fs.existsSync(path.join(p0, 'junit.xml')), 'JUnit is written');
    assert.ok(fs.existsSync(path.join(p0, 'coverage-xml', 'index.xml')), 'coverage-xml is written');
    const manifest = JSON.parse(fs.readFileSync(path.join(path.dirname(p0), 'run.json'), 'utf8')) as { profile: string };
    assert.equal(manifest.profile, 'mutation');
  });
});
