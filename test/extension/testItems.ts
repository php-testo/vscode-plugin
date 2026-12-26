import * as assert from 'node:assert/strict';
import * as vscode from 'vscode';
import type { TestoExports, TestoExtensionApi } from '../../src/extension';
import { spawnFile } from '../../src/testo/spawnFile';

/** The labels of [collection], sorted. */
export function labels(collection: vscode.TestItemCollection): string[] {
  const result: string[] = [];
  collection.forEach((item) => {
    result.push(item.label);
  });
  return result.sort();
}

/** The item labelled [label] in [collection]; fails the test when there is none. */
export function child(collection: vscode.TestItemCollection, label: string): vscode.TestItem {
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
export function recordOutcomes(controller: vscode.TestController): Map<string, string> {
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

/** The PHP the extension tests run: `TESTO_PHP`, else `php` from the `PATH`. */
export function testPhp(): string {
  const php = process.env['TESTO_PHP'];
  return php !== undefined && php !== '' ? php : 'php';
}

/** Whether [php] loads Xdebug, with [php] started as the extension starts it: `php` on the PATH as a .bat too (#628). */
export function hasXdebug(php: string): Promise<boolean> {
  return new Promise((resolve) => {
    let modules = '';
    const child = spawnFile(php, ['-m']);
    child.stdout.setEncoding('utf8');
    child.stdout.on('data', (chunk: string) => {
      modules += chunk;
    });
    child.on('error', () => { resolve(false); });
    child.on('close', () => { resolve(/^xdebug$/im.test(modules)); });
  });
}

/**
 * Sets `testo.php` to `TESTO_PHP`, or removes it. The test VS Code keeps its user settings between runs, so a value an
 * earlier run left there would otherwise decide which PHP runs.
 */
export async function useTestPhp(): Promise<void> {
  const php = process.env['TESTO_PHP'];
  await vscode.workspace.getConfiguration('testo').update('php', php !== undefined && php !== '' ? php : undefined, vscode.ConfigurationTarget.Global);
}

/**
 * Sets the workspace setting `testo.<key>`, or removes it when [value] is undefined. On Windows the `.vscode` folder
 * an earlier suite removed may stay pending deletion while VS Code's watcher holds it, and a write into it fails with
 * EPERM until it is gone, so the write is retried for up to 10 seconds.
 */
export async function updateWorkspaceSetting(key: string, value: unknown): Promise<void> {
  const deadline = Date.now() + 10000;
  for (;;) {
    try {
      await vscode.workspace.getConfiguration('testo').update(key, value, vscode.ConfigurationTarget.Workspace);
      return;
    } catch (error: unknown) {
      if (!String(error).includes('EPERM') || Date.now() > deadline) {
        throw error;
      }
      await new Promise((resolve) => setTimeout(resolve, 200));
    }
  }
}

/** Activates the extension with the PHP of {@link useTestPhp} and waits for the first discovery. */
export async function activateTesto(): Promise<TestoExtensionApi> {
  await useTestPhp();
  const extension = vscode.extensions.getExtension<TestoExports>('Testo.testo-vscode');
  assert.ok(extension, 'the extension is installed');
  const api = await (await extension.activate()).api;
  await api.discovered;
  return api;
}
