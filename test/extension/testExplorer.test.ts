import * as assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import * as vscode from 'vscode';
import type { TestoExports, TestoExtensionApi } from '../../src/extension';
import { DebugRunLock } from '../../src/testo/debugRun';
import type { RunObserver } from '../../src/testo/runObserver';
import { TestRunner } from '../../src/vscode/testRunner';
import { testPhp, useTestPhp } from './testItems';

/** What the extension reported on a run, by test item label. */
interface Reported {
  readonly started: string[];
  readonly outcomes: Map<string, string>;
  readonly messages: Map<string, vscode.TestMessage>;
  /** Everything the runs wrote to their output. */
  readonly output: string[];
  /** How many runs the extension created and how many of them ended. */
  readonly runs: { created: number; ended: number };
}

/** Records the outcomes the extension reports, by wrapping the runs its controller creates. */
function recordRuns(controller: vscode.TestController): Reported {
  const reported: Reported = { started: [], outcomes: new Map(), messages: new Map(), output: [], runs: { created: 0, ended: 0 } };
  const createTestRun = controller.createTestRun.bind(controller);
  controller.createTestRun = (request, name, persist) => {
    const run = createTestRun(request, name, persist);
    reported.runs.created++;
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
          if (property === 'appendOutput') {
            reported.output.push(String(args[0]));
          } else if (property === 'end') {
            reported.runs.ended++;
          } else if (property === 'started') {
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

/** An abstract class and its two subclasses: `inherited` passes in OneTest and fails in TwoTest. */
const ABSTRACT_FILES = ['tests/Base/AbstractBaseTest.php', 'tests/Base/OneTest.php', 'tests/Base/TwoTest.php'];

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
    await useTestPhp();
    const extension = vscode.extensions.getExtension<TestoExports>('Testo.testo-vscode');
    assert.ok(extension, 'the extension is installed');
    api = await (await extension.activate()).api;
    await api.discovered;
  });

  it('takes the fixture for a Testo project and shows every Testo view, welcome text and menu entry only there', async () => {
    const extension = vscode.extensions.getExtension<TestoExports>('Testo.testo-vscode');
    assert.ok(extension);
    assert.equal((await extension.activate()).enabled(), true);
    const json = extension.packageJSON as {
      activationEvents: string[];
      contributes: {
        views: Record<string, { id: string; when?: string }[]>;
        viewsWelcome: { view: string; when?: string }[];
        menus: Record<string, { command: string; when?: string }[]>;
        debuggers: { type: string; when?: string }[];
      };
    };
    assert.deepEqual(json.activationEvents, [
      'workspaceContains:**/testo.php',
      'workspaceContains:**/composer.json',
      'onLanguage:php',
      'onDebugResolve:testo',
      'onDebugDynamicConfigurations:testo',
    ]);
    const gated = [
      ...Object.values(json.contributes.views).flat().map((view) => [view.id, view.when]),
      ...json.contributes.viewsWelcome.map((welcome) => [welcome.view, welcome.when]),
      ...json.contributes.debuggers.map((debuggerType) => [`debugger ${debuggerType.type}`, debuggerType.when]),
      ...Object.entries(json.contributes.menus).flatMap(([menu, entries]) =>
        entries.filter((entry) => entry.when !== 'false').map((entry) => [`${menu} ${entry.command}`, entry.when]),
      ),
    ];
    assert.deepEqual(
      gated.filter(([, when]) => !(when ?? '').startsWith('testo.enabled')),
      [],
      'every entry starts with testo.enabled',
    );
  });

  it('shows the test files, classes, methods and functions of the workspace', () => {
    assert.deepEqual(labels(api.controller.items), ['src/math.php', ...ABSTRACT_FILES, 'tests/CalculatorTest.php', 'tests/DataProviderTest.php', 'tests/GraderTest.php', 'tests/GreeterTest.php', 'tests/MathTest.php', 'tests/PricingTest.php', 'tests/functions.php']);
    const calculator = child(child(api.controller.items, 'tests/CalculatorTest.php').children, 'CalculatorTest');
    assert.deepEqual(labels(calculator.children), ['adds', 'failsOnPurpose', 'skipped']);
    const adds = child(calculator.children, 'adds');
    assert.equal(adds.range?.start.line, 13, 'the run icon sits on the method name (line 14 of the file)');
    assert.deepEqual(labels(child(api.controller.items, 'tests/functions.php').children), ['standaloneFunction']);
    assert.deepEqual(labels(child(api.controller.items, 'src/math.php').children), ['sum']);
  });

  it('offers a Debug profile next to the Run profile', () => {
    assert.equal(api.debugProfile.kind, vscode.TestRunProfileKind.Debug);
    assert.equal(api.debugProfile.label, 'Debug');
  });

  it('names PHP Debug and starts no process when a debug run finds it missing', async () => {
    // The test VS Code runs with --disable-extensions, so PHP Debug is absent.
    assert.equal(vscode.extensions.getExtension('xdebug.php-debug'), undefined);
    const reported = recordRuns(api.controller);
    const adds = child(child(child(api.controller.items, 'tests/CalculatorTest.php').children, 'CalculatorTest').children, 'adds');
    const cancellation = new vscode.CancellationTokenSource();
    await api.debugProfile.runHandler(new vscode.TestRunRequest([adds]), cancellation.token);
    cancellation.dispose();
    assert.deepEqual(reported.runs, { created: 1, ended: 1 });
    assert.deepEqual(reported.started, [], 'no test starts');
    assert.ok(
      reported.output.some((text) => text.includes('PHP Debug extension (xdebug.php-debug)')),
      reported.output.join(''),
    );
    assert.ok(!reported.output.some((text) => text.startsWith('> ')), 'no Testo process starts');
  });

  it('puts Run and Debug of the file into the editor title run menu of Testo test files only', () => {
    const extension = vscode.extensions.getExtension('Testo.testo-vscode');
    assert.ok(extension);
    const json = extension.packageJSON as {
      contributes: {
        menus: Record<string, { command: string; when?: string; group?: string }[]>;
        commands: { command: string; title: string; icon?: unknown }[];
      };
    };
    const entries = json.contributes.menus['editor/title/run'] ?? [];
    assert.deepEqual(
      entries.map((entry) => [entry.command, entry.when]),
      [
        ['testo.runFile', 'testo.enabled && resourcePath in testo.testFiles'],
        ['testo.debugFile', 'testo.enabled && resourcePath in testo.testFiles'],
        ['testo.coverageFile', 'testo.enabled && resourcePath in testo.testFiles'],
      ],
    );
    const commands = new Map(json.contributes.commands.map((command) => [command.command, command]));
    assert.equal(commands.get('testo.runFile')?.title, 'Run Testo Tests in File');
    assert.equal(commands.get('testo.debugFile')?.title, 'Debug Testo Tests in File');
    assert.equal(commands.get('testo.coverageFile')?.title, 'Run Testo Tests in File with Coverage');
    assert.ok(commands.get('testo.runFile')?.icon !== undefined, 'the entry carries the Testo icon');
    const files = api.editorTestFiles().map((file) => path.basename(file)).sort();
    assert.deepEqual(files, [
      'AbstractBaseTest.php',
      'CalculatorTest.php',
      'DataProviderTest.php',
      'GraderTest.php',
      'GreeterTest.php',
      'MathTest.php',
      'OneTest.php',
      'PricingTest.php',
      'TwoTest.php',
      'functions.php',
      'math.php',
    ]);
    assert.ok(!files.includes('testo.php'), 'a PHP file without tests gets no entry');
    assert.ok(!files.includes('Grader.php'), 'a source class without inline tests gets no entry');
  });

  it('puts a Testo view container with the Testo icon on the activity bar', async () => {
    const extension = vscode.extensions.getExtension('Testo.testo-vscode');
    assert.ok(extension);
    const icon = vscode.Uri.joinPath(extension.extensionUri, 'resources', 'icons', 'testo', 'activity.svg');
    assert.ok((await vscode.workspace.fs.stat(icon)).size > 0, 'the activity bar icon is packaged');
    assert.ok((await vscode.commands.getCommands(true)).includes('workbench.view.extension.testo'), 'VS Code knows the container');
    await vscode.commands.executeCommand('workbench.view.extension.testo');
  });

  it('runs everything and maps each result to its item', async function () {
    this.timeout(180000);
    const reported = recordRuns(api.controller);
    await runAllFromTestExplorer(reported);
    const expected = ['adds', 'failsOnPurpose', 'skipped', 'standaloneFunction', 'Dataset #0 [0]', 'Dataset #1 [1]'];
    await waitFor(
      () => reported.outcomes.size >= expected.length,
      () => {
        const missing = expected.filter((label) => !reported.outcomes.has(label));
        return [
          `all results: ${String(reported.outcomes.size)} of ${String(expected.length)} arrived, missing ${missing.join(', ')}`,
          `runs created ${String(reported.runs.created)}, ended ${String(reported.runs.ended)}`,
          `started: ${reported.started.join(', ')}`,
          `run output (last 2000 characters): ${reported.output.join('').slice(-2000)}`,
        ].join('\n');
      },
    );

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

  it('runs an abstract class in its subclasses only and gives it their worst outcome', async () => {
    const reported = recordRuns(api.controller);
    const abstract = child(child(api.controller.items, 'tests/Base/AbstractBaseTest.php').children, 'AbstractBaseTest');
    await api.run(new vscode.TestRunRequest([abstract]));
    assert.deepEqual(reported.started.filter((label) => label === 'inherited').length, 2, 'once in each subclass');
    assert.equal(reported.outcomes.get('AbstractBaseTest'), 'failed', 'TwoTest fails');
    assert.ok(!reported.output.join('').includes('No tests were executed'), 'the abstract file itself is not run');
  });

  it('runs a subclass test once when the request also holds its abstract test', async () => {
    const reported = recordRuns(api.controller);
    const abstract = child(child(api.controller.items, 'tests/Base/AbstractBaseTest.php').children, 'AbstractBaseTest');
    const oneFile = child(api.controller.items, 'tests/Base/OneTest.php');
    await api.run(new vscode.TestRunRequest([child(abstract.children, 'inherited'), oneFile]));
    assert.deepEqual(reported.started.filter((label) => label === 'inherited').length, 2, 'once in each subclass');
    assert.equal(reported.outcomes.get('AbstractBaseTest'), undefined, 'the class item was not requested');
  });

  it('gives a hidden abstract class no outcome when its subclasses run', async () => {
    const reported = recordRuns(api.controller);
    const abstractFile = child(api.controller.items, 'tests/Base/AbstractBaseTest.php');
    const subclasses = ['tests/Base/OneTest.php', 'tests/Base/TwoTest.php'].map((file) => child(api.controller.items, file));
    await api.run(new vscode.TestRunRequest([abstractFile, ...subclasses], [child(abstractFile.children, 'AbstractBaseTest')]));
    assert.equal(reported.started.filter((label) => label === 'inherited').length, 2, 'both subclasses run');
    assert.equal(reported.outcomes.get('AbstractBaseTest'), undefined);
  });

  it('runs the tests of the file from the editor title through the Test Explorer runner', async function () {
    this.timeout(180000);
    const reported = recordRuns(api.controller);
    const file = vscode.Uri.file(path.join(workspaceRoot(), 'tests', 'CalculatorTest.php'));
    await vscode.commands.executeCommand('testo.runFile', file);
    assert.deepEqual(reported.runs, { created: 1, ended: 1 });
    assert.deepEqual(Object.fromEntries(reported.outcomes), { adds: 'passed', failsOnPurpose: 'failed', skipped: 'skipped' });
  });

  it('debugs the tests of the file from the editor title', async () => {
    const reported = recordRuns(api.controller);
    const file = vscode.Uri.file(path.join(workspaceRoot(), 'tests', 'CalculatorTest.php'));
    await vscode.commands.executeCommand('testo.debugFile', file);
    assert.deepEqual(reported.runs, { created: 1, ended: 1 });
    assert.ok(
      reported.output.some((text) => text.includes('PHP Debug extension (xdebug.php-debug)')),
      'the debug run reached the Debug profile, which finds PHP Debug missing in the test VS Code',
    );
  });

  it('runs everything but the tests hidden in the Test Explorer', async () => {
    const reported = recordRuns(api.controller);
    const calculator = child(child(api.controller.items, 'tests/CalculatorTest.php').children, 'CalculatorTest');
    await api.run(new vscode.TestRunRequest(undefined, [child(calculator.children, 'skipped')]));
    assert.ok(!reported.started.includes('skipped'), 'the hidden test does not start');
    assert.equal(reported.outcomes.get('skipped'), undefined, 'the hidden test gets no result');
    assert.equal(reported.outcomes.get('adds'), 'passed');
    assert.equal(reported.outcomes.get('failsOnPurpose'), 'failed');
    assert.equal(reported.outcomes.get('standaloneFunction'), 'passed');
    assert.equal(reported.outcomes.get('Dataset #0 [0]'), 'passed', 'the other files still run whole');
  });

  it('leaves the views of the debug run in progress alone when it refuses a second one', async () => {
    const calls: string[] = [];
    const observer: RunObserver = {
      runStarted: () => calls.push('runStarted'),
      processStarted: () => calls.push('processStarted'),
      stdout: () => undefined,
      stderr: () => undefined,
      processFailed: () => calls.push('processFailed'),
      processExited: () => calls.push('processExited'),
      notice: () => calls.push('notice'),
      runEnded: () => calls.push('runEnded'),
    };
    const lock = new DebugRunLock();
    assert.ok(lock.take(), 'a debug run is in progress');
    const reported = recordRuns(api.controller);
    const runner = new TestRunner(api.controller, api.tree, observer, undefined, lock);
    const cancellation = new vscode.CancellationTokenSource();
    await runner.debug(new vscode.TestRunRequest(), cancellation.token);
    cancellation.dispose();
    assert.deepEqual(calls, [], 'the panel hears nothing of the refused run');
    assert.deepEqual(reported.runs, { created: 1, ended: 1 });
    assert.ok(reported.output.some((text) => text.includes('A Testo debug run is already in progress.')));
  });

  it('tells an observer about the run, its processes and their raw output', async () => {
    const calls: string[] = [];
    const stdout: string[] = [];
    const observer: RunObserver = {
      runStarted: (folders) => calls.push(`runStarted ${folders.map((folder) => path.basename(folder)).join()}`),
      processStarted: (process, folder) => calls.push(`processStarted ${String(process)} ${path.basename(folder)}`),
      stdout: (_process, line) => stdout.push(line),
      stderr: () => undefined,
      processFailed: (process, message) => calls.push(`processFailed ${String(process)} ${message}`),
      processExited: (process, code) => calls.push(`processExited ${String(process)} ${String(code)}`),
      notice: (folder, text, isError) => calls.push(`notice ${path.basename(folder)} ${String(isError)} ${text}`),
      runEnded: (stopped) => calls.push(`runEnded ${String(stopped)}`),
    };
    const runner = new TestRunner(api.controller, api.tree, observer);
    const calculator = child(child(api.controller.items, 'tests/CalculatorTest.php').children, 'CalculatorTest');
    const request = new vscode.TestRunRequest([child(calculator.children, 'adds')]);
    const cancellation = new vscode.CancellationTokenSource();
    await runner.run(request, cancellation.token);
    assert.deepEqual(calls, ['runStarted workspace', 'processStarted 0 workspace', 'processExited 0 0', 'runEnded false']);
    assert.ok(stdout.some((line) => line.startsWith("##teamcity[testFinished name='adds'")), 'service messages come raw');

    const testo = vscode.workspace.getConfiguration('testo');
    await testo.update('executable', 'missing/testo', vscode.ConfigurationTarget.Global);
    calls.length = 0;
    try {
      await runner.run(request, cancellation.token);
    } finally {
      await testo.update('executable', undefined, vscode.ConfigurationTarget.Global);
      cancellation.dispose();
    }
    assert.equal(calls.length, 3, calls.join('\n'));
    assert.match(calls[1] ?? '', /^notice workspace true Testo is not found at /);
    assert.equal(calls[2], 'runEnded false');

    const php = testo.inspect<string>('php')?.globalValue;
    await testo.update('php', path.join(os.tmpdir(), 'no-such-php', 'php.exe'), vscode.ConfigurationTarget.Global);
    calls.length = 0;
    const again = new vscode.CancellationTokenSource();
    try {
      await runner.run(request, again.token);
    } finally {
      await testo.update('php', php, vscode.ConfigurationTarget.Global);
      again.dispose();
    }
    assert.equal(calls.length, 5, calls.join('\n'));
    assert.equal(calls[1], 'processStarted 0 workspace');
    assert.match(calls[2], /^processFailed 0 /);
    assert.deepEqual(calls.slice(3), ['processExited 0 null', 'runEnded false'], 'a process that never started has no exit code');
  });

  it('shows the latest run in the Testo panel', async () => {
    await vscode.commands.executeCommand('testo.panel.focus');
    await api.run(new vscode.TestRunRequest());
    const state = api.panelState();
    // Testo 0.10.63's summary of a run of the fixture workspace: 19 tests, 16 passed, 2 failed, 1 skipped.
    assert.equal(state.verdict, 'failure');
    assert.deepEqual(state.counters, [
      { status: 'passed', count: 16 },
      { status: 'failed', count: 2 },
      { status: 'skipped', count: 1 },
    ]);
    assert.deepEqual(state.progress, { finished: 19, total: 19 });
    const tops = state.root.children.map((id) => state.nodes[id]?.name).sort();
    assert.deepEqual(tops, ['Sources', 'Unit'], 'the Testo suites hang under the root');
  });

  it('opens the line of a data set the user opens in the Testo panel', async () => {
    await api.run(new vscode.TestRunRequest());
    const state = api.panelState();
    const dataSet = Object.values(state.nodes).find((node) => node.name === 'Dataset #1 [two]');
    assert.ok(dataSet !== undefined, Object.values(state.nodes).map((node) => node.name).join(', '));
    await vscode.commands.executeCommand('workbench.action.closeAllEditors');

    api.panelMessage({ type: 'open', nodeId: dataSet.id });

    const file = path.join(workspaceRoot(), 'tests', 'DataProviderTest.php');
    // Dataset #1 [two] is the provider's second data set: its yield line in the fixture.
    const yieldLine = fs.readFileSync(file, 'utf8').split(/\r?\n/).findIndex((line) => line.includes("yield 'two'"));
    const editor = (): vscode.TextEditor | undefined => vscode.window.activeTextEditor;
    await waitFor(
      () => editor()?.document.uri.fsPath.toLowerCase() === file.toLowerCase(),
      () => `active editor: ${editor()?.document.uri.fsPath ?? 'none'}`,
    );
    assert.equal(editor()?.selection.start.line, yieldLine);
  });

  it('runs the tests when testo.php is a .bat wrapper of PHP (#628)', async function () {
    if (process.platform !== 'win32') {
      this.skip();
    }
    const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'testo php & wrapper '));
    const batch = path.join(folder, 'php84.bat');
    fs.writeFileSync(batch, `@"${testPhp()}" %*\r\n`);
    const testo = vscode.workspace.getConfiguration('testo');
    const php = testo.inspect<string>('php')?.globalValue;
    await testo.update('php', batch, vscode.ConfigurationTarget.Global);
    try {
      const reported = recordRuns(api.controller);
      const calculator = child(child(api.controller.items, 'tests/CalculatorTest.php').children, 'CalculatorTest');
      await api.run(new vscode.TestRunRequest([child(calculator.children, 'adds')]));
      assert.deepEqual([...reported.outcomes.entries()], [['adds', 'passed']], reported.output.join('').slice(-2000));
    } finally {
      await testo.update('php', php, vscode.ConfigurationTarget.Global);
      fs.rmSync(folder, { recursive: true, force: true });
    }
  });

  it('runs the PHP of php.validate.executablePath when testo.php is empty, and says so in the Testo channel', async () => {
    const testo = vscode.workspace.getConfiguration('testo');
    const validate = vscode.workspace.getConfiguration('php.validate');
    const own = testo.inspect<string>('php')?.globalValue;
    const php = testPhp();
    await testo.update('php', undefined, vscode.ConfigurationTarget.Global);
    await validate.update('executablePath', php, vscode.ConfigurationTarget.Global);
    try {
      const reported = recordRuns(api.controller);
      const calculator = child(child(api.controller.items, 'tests/CalculatorTest.php').children, 'CalculatorTest');
      await api.run(new vscode.TestRunRequest([child(calculator.children, 'adds')]));
      assert.deepEqual([...reported.outcomes.entries()], [['adds', 'passed']]);
      const folder = vscode.workspace.workspaceFolders?.[0];
      assert.ok(folder, 'the fixture workspace is open');
      const lines = api.discoveryLog();
      assert.ok(lines.includes(`PHP for ${folder.uri.fsPath}: ${php} (from php.validate.executablePath)`), lines.join('\n'));
    } finally {
      await validate.update('executablePath', undefined, vscode.ConfigurationTarget.Global);
      await testo.update('php', own, vscode.ConfigurationTarget.Global);
    }
  });

  it('follows a folder renamed on disk by another program (spec S2, criterion 28)', async function () {
    this.timeout(60000);
    const root = workspaceRoot();
    const moved = ['tests/Moved/AbstractBaseTest.php', 'tests/Moved/OneTest.php', 'tests/Moved/TwoTest.php'];
    const has = (expected: readonly string[], absent: readonly string[]): boolean => {
      const now = labels(api.controller.items);
      return expected.every((label) => now.includes(label)) && absent.every((label) => !now.includes(label));
    };
    fs.renameSync(path.join(root, 'tests', 'Base'), path.join(root, 'tests', 'Moved'));
    try {
      await waitFor(() => has(moved, ABSTRACT_FILES), () => `the moved files, got ${labels(api.controller.items).join(', ')}`);
    } finally {
      fs.renameSync(path.join(root, 'tests', 'Moved'), path.join(root, 'tests', 'Base'));
    }
    await waitFor(() => has(ABSTRACT_FILES, moved), () => `the files back, got ${labels(api.controller.items).join(', ')}`);
  });

  it('keeps files that testo.exclude leaves out away from the tree', async () => {
    const testo = vscode.workspace.getConfiguration('testo');
    const folder = vscode.workspace.workspaceFolders?.[0];
    assert.ok(folder, 'the fixture workspace is open');
    const functions = vscode.Uri.joinPath(folder.uri, 'tests', 'functions.php');
    await testo.update('exclude', '{**/vendor/**,tests/functions.php}', vscode.ConfigurationTarget.Global);
    try {
      await vscode.commands.executeCommand('testo.refresh');
      assert.deepEqual(labels(api.controller.items), ['src/math.php', ...ABSTRACT_FILES, 'tests/CalculatorTest.php', 'tests/DataProviderTest.php', 'tests/GraderTest.php', 'tests/GreeterTest.php', 'tests/MathTest.php', 'tests/PricingTest.php'], 'Refresh drops it');

      await vscode.workspace.openTextDocument(functions);
      await editDocument((edit) => {
        edit.insert(functions, new vscode.Position(0, 0), '\n');
      });
      await new Promise((resolve) => setTimeout(resolve, 500));
      assert.deepEqual(labels(api.controller.items), ['src/math.php', ...ABSTRACT_FILES, 'tests/CalculatorTest.php', 'tests/DataProviderTest.php', 'tests/GraderTest.php', 'tests/GreeterTest.php', 'tests/MathTest.php', 'tests/PricingTest.php'], 'an edit does not add it');
      await editDocument((edit) => {
        edit.delete(functions, new vscode.Range(0, 0, 1, 0));
      });
    } finally {
      await testo.update('exclude', undefined, vscode.ConfigurationTarget.Global);
    }
    await vscode.commands.executeCommand('testo.refresh');
    assert.deepEqual(labels(api.controller.items), ['src/math.php', ...ABSTRACT_FILES, 'tests/CalculatorTest.php', 'tests/DataProviderTest.php', 'tests/GraderTest.php', 'tests/GreeterTest.php', 'tests/MathTest.php', 'tests/PricingTest.php', 'tests/functions.php']);
  });
});

function workspaceRoot(): string {
  const folder = vscode.workspace.workspaceFolders?.[0];
  assert.ok(folder !== undefined, 'the fixture workspace is open');
  return folder.uri.fsPath;
}

async function editDocument(change: (edit: vscode.WorkspaceEdit) => void): Promise<void> {
  const edit = new vscode.WorkspaceEdit();
  change(edit);
  assert.ok(await vscode.workspace.applyEdit(edit), 'the edit applies');
}

async function waitFor(condition: () => boolean, what: () => string, timeoutMs = 60000): Promise<void> {
  if (!(await holdsWithin(condition, timeoutMs))) {
    throw new Error(`timed out waiting for ${what()}`);
  }
}

async function holdsWithin(condition: () => boolean, timeoutMs: number): Promise<boolean> {
  const deadline = Date.now() + timeoutMs;
  while (!condition()) {
    if (Date.now() > deadline) {
      return false;
    }
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  return true;
}

/**
 * Runs `testing.runAll` until it starts a run of the extension. The workbench learns the test tree from the extension
 * host asynchronously; under load it can still hold no tests and then runs nothing (#495). A run that starts and loses
 * results still fails the caller's wait.
 */
async function runAllFromTestExplorer(reported: Reported, attempts = 6): Promise<void> {
  for (let attempt = 0; attempt < attempts; attempt++) {
    await vscode.commands.executeCommand('testing.runAll');
    if (await holdsWithin(() => reported.runs.created > 0, 10000)) {
      return;
    }
    console.log(`testing.runAll attempt ${String(attempt + 1)} started no run; trying again`);
  }
  throw new Error(`testing.runAll started no run of the extension in ${String(attempts)} attempts`);
}
