import * as assert from 'node:assert/strict';
import * as vscode from 'vscode';
import type { TestoExports, TestoExtensionApi } from '../../src/extension';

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

/** Activates the extension with the PHP of `TESTO_PHP` and waits for the first discovery. */
export async function activateTesto(): Promise<TestoExtensionApi> {
  const php = process.env['TESTO_PHP'];
  if (php !== undefined && php !== '') {
    await vscode.workspace.getConfiguration('testo').update('php', php, vscode.ConfigurationTarget.Global);
  }
  const extension = vscode.extensions.getExtension<TestoExports>('Testo.testo-vscode');
  assert.ok(extension, 'the extension is installed');
  const api = await (await extension.activate()).api;
  await api.discovered;
  return api;
}
