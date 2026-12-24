import * as assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as vscode from 'vscode';
import type { TestoExports, TestoExtensionApi } from '../../src/extension';
import { useTestPhp } from './testItems';

interface LaunchedRun {
  readonly profile: string | undefined;
  readonly passed: string[];
  readonly started: string[];
  readonly ended: Promise<void>;
}

/** Hands over the next test run [controller] creates: its profile, the items that start and pass, and its end. */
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
        started: [],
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
            if (property === 'passed' || property === 'started') {
              launched[property].push((args[0] as vscode.TestItem).label);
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
    await useTestPhp();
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

  it('runs with the named profile a launch configuration names, and with run kind under «Run Without Debugging»', async () => {
    const settingsFolder = path.join(folder.uri.fsPath, '.vscode');
    const settingsFolderExisted = fs.existsSync(settingsFolder);
    const configuration = vscode.workspace.getConfiguration('testo');
    await configuration.update('profiles', [{ name: 'Arithmetic', kinds: ['run', 'debug'], groups: ['arithmetic'] }], vscode.ConfigurationTarget.Workspace);
    try {
      const deadline = Date.now() + 10000;
      while (api.namedProfiles.find('Arithmetic', 'run') === undefined && Date.now() < deadline) {
        await new Promise((resolve) => setTimeout(resolve, 50));
      }
      const run = nextRun(api.controller);
      await vscode.debug.startDebugging(
        folder,
        { type: 'testo', request: 'launch', name: 'Testo: Arithmetic', kind: 'debug', profile: 'Arithmetic', paths: ['tests'] },
        { noDebug: true },
      );
      const launched = await run;
      await launched.ended;
      assert.equal(launched.profile, 'Arithmetic');
    } finally {
      await configuration.update('profiles', undefined, vscode.ConfigurationTarget.Workspace);
      if (!settingsFolderExisted) {
        fs.rmSync(settingsFolder, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
      }
    }
  });

  it('runs the test at the line a path names, or its class between the tests', async () => {
    const test = nextRun(api.controller);
    await vscode.debug.startDebugging(
      folder,
      { type: 'testo', request: 'launch', name: 'Testo: current test', paths: ['tests/CalculatorTest.php:22'] },
      { noDebug: true },
    );
    const atTest = await test;
    await atTest.ended;
    assert.deepEqual(atTest.started, ['failsOnPurpose']);
    const between = nextRun(api.controller);
    await vscode.debug.startDebugging(
      folder,
      { type: 'testo', request: 'launch', name: 'Testo: current test', paths: ['tests/CalculatorTest.php:18'] },
      { noDebug: true },
    );
    const atClass = await between;
    await atClass.ended;
    assert.deepEqual([...atClass.started].sort(), ['adds', 'failsOnPurpose', 'skipped']);
  });
});
