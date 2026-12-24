import { existsSync, mkdirSync, renameSync } from 'node:fs';
import { createRequire } from 'node:module';
import * as path from 'node:path';
import type { TestProject } from 'vitest/node';

/** The path of the happy-dom bundle that `vitest.config.mts` puts in the environment options. */
export function bundlePathOf(options: Record<string, unknown>): string {
  const bundle = options['happyDomBundle'];
  if (typeof bundle !== 'string') {
    throw new Error('environmentOptions.happyDomBundle must name the happy-dom bundle (vitest.config.mts)');
  }
  return bundle;
}

/**
 * Vitest global setup: builds happy-dom into one CommonJS file, once per happy-dom version.
 *
 * Loading happy-dom's 600 ES modules one by one can take longer than the minute vitest gives a worker to set up its
 * environment on a loaded Windows machine; the same code as one file loads in about a second.
 */
export default async function setup(project: TestProject): Promise<void> {
  const bundle = bundlePathOf(project.config.environmentOptions);
  if (existsSync(bundle)) {
    return;
  }
  const entry = createRequire(path.join(project.config.root, 'package.json')).resolve('happy-dom');
  mkdirSync(path.dirname(bundle), { recursive: true });
  const partial = `${bundle}.${String(process.pid)}.tmp`;
  const { build } = await import('esbuild');
  await build({ entryPoints: [entry], bundle: true, platform: 'node', format: 'cjs', outfile: partial, logLevel: 'error' });
  // A rename, so a parallel run never loads a half-written bundle.
  renameSync(partial, bundle);
}
