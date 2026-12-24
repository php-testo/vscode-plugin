import * as assert from 'node:assert/strict';
import * as vscode from 'vscode';
import type { TestoExports, TestoExtensionApi } from '../../src/extension';

interface LaunchedRun {
  readonly profile: string | undefined;
  readonly passed: string[];
  readonly ended: Promise<void>;
}

/** Hands over the next test run [controller] creates: its profile, the items that pass, and its end. */
function nextRun(controller: vscode.TestController): Promise<LaunchedRun> {
  const createTestRun = controller.createTestRun.bind(controller);
  return new Promise((resolve) => {
    controller.createTestRun = (request, name, persist) => {
      controller.createTestRun = createTestRun;
      const run = createTestRun(request, name, persist);
      let end = (): void => undefined;
      const launched: LaunchedRun = {
        profile: request.profile?.label,
        passed: [],
        ended: new Promise((done) => {
          end = done;
        }),
      };
      resolve(launched);
      return new Proxy(run, {
        get(target, property, receiver) {
          const original: unknown = Reflect.get(target, property, receiver);
          if (typeof original !== 'function') {
            return original;
          }
          return (...args: unknown[]) => {
            if (property === 'passed') {
              launched.passed.push((args[0] as vscode.TestItem).label);
            }
            const result = (original as (...values: unknown[]) => unknown).apply(target, args);
            if (property === 'end') {
              end();
            }
            return result;
          };
        },
      });
    };
  });
}

describe('Testo in Run and Debug', () => {
  let api: TestoExtensionApi;
  let folder: vscode.WorkspaceFolder;

  before(async () => {
    const php = process.env['TESTO_PHP'];
    if (php !== undefined && php !== '') {
      await vscode.workspace.getConfiguration('testo').update('php', php, vscode.ConfigurationTarget.Global);
    }
    const extension = vscode.extensions.getExtension<TestoExports>('Testo.testo-vscode');
    assert.ok(extension, 'the extension is installed');
    api = await (await extension.activate()).api;
    await api.discovered;
    const first = vscode.workspace.workspaceFolders?.[0];
    assert.ok(first, 'the fixture workspace is open');
    folder = first;
  });

  it('runs the tests of the paths a testo launch configuration names, with the Run profile', async () => {
    const run = nextRun(api.controller);
    const started = await vscode.debug.startDebugging(folder, {
      type: 'testo',
      request: 'launch',
      name: 'Testo: calculator',
      kind: 'run',
      paths: ['tests/CalculatorTest.php'],
    });
    assert.equal(started, false, 'no debug session of its own');
    const launched = await run;
    await launched.ended;
    assert.equal(launched.profile, 'Run');
    assert.deepEqual(launched.passed, ['adds'], 'failsOnPurpose fails and skipped is skipped');
  });

  it('runs instead of debugging for «Run Without Debugging»', async () => {
    const run = nextRun(api.controller);
    await vscode.debug.startDebugging(
      folder,
      { type: 'testo', request: 'launch', name: 'Testo: math', paths: ['${workspaceFolder}/tests/MathTest.php'] },
      { noDebug: true },
    );
    const launched = await run;
    await launched.ended;
    assert.equal(launched.profile, 'Run');
    assert.ok(launched.passed.length > 0, 'the math tests ran');
  });
});
