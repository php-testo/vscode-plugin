import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { build } from 'esbuild';
import { describe, expect, it } from 'vitest';

const root = join(__dirname, '..', '..');

/** The npm package a path under `node_modules` belongs to, or undefined for the project's own files. */
function packageOf(path: string): string | undefined {
  const marker = 'node_modules/';
  const at = path.replace(/\\/g, '/').lastIndexOf(marker);
  if (at < 0) {
    return undefined;
  }
  const parts = path.replace(/\\/g, '/').slice(at + marker.length).split('/');
  const [first, second] = parts;
  return first?.startsWith('@') === true && second !== undefined ? `${first}/${second}` : first;
}

function manifestOf(name: string, from: string): { dir: string; dependencies: string[] } {
  // Node's lookup: the requiring package's own node_modules first, then the top level.
  for (const dir of [join(from, 'node_modules', name), join(root, 'node_modules', name)]) {
    const file = join(dir, 'package.json');
    if (existsSync(file)) {
      const manifest = JSON.parse(readFileSync(file, 'utf8')) as { dependencies?: Record<string, string> };
      return { dir, dependencies: Object.keys(manifest.dependencies ?? {}) };
    }
  }
  throw new Error(`${name} is not installed`);
}

/**
 * The packages whose code ships in a bundle. A package may ship a pre-bundled file that inlines its own
 * dependencies (minimatch's `index.min.js` does), so each one's `dependencies` count too.
 */
function withDependencies(names: Iterable<string>): Set<string> {
  const found = new Set<string>();
  const visit = (name: string, from: string): void => {
    if (found.has(name)) {
      return;
    }
    found.add(name);
    const { dir, dependencies } = manifestOf(name, from);
    for (const dependency of dependencies) {
      visit(dependency, dir);
    }
  };
  for (const name of names) {
    visit(name, root);
  }
  return found;
}

async function shippedPackages(): Promise<Set<string>> {
  const { bundles, copies } = await import('../../scripts/bundles.mjs');
  const bundled = new Set<string>();
  for (const options of bundles) {
    const result = await build({ ...options, absWorkingDir: root, write: false, metafile: true, logLevel: 'silent' });
    for (const input of Object.keys(result.metafile.inputs)) {
      const name = packageOf(input);
      if (name !== undefined) {
        bundled.add(name);
      }
    }
  }
  const shipped = withDependencies(bundled);
  // A copied file is that file alone: tree-sitter-php's native build dependencies do not ship with its WASM.
  for (const [from] of copies) {
    const name = packageOf(from);
    if (name !== undefined) {
      shipped.add(name);
    }
  }
  return shipped;
}

const NOTICES = (): string => readFileSync(join(root, 'THIRD-PARTY-NOTICES.md'), 'utf8');

/** The packages whose code ships in dist/, each named as «npm package [`name`](url)». */
function noticedPackages(): Set<string> {
  return new Set([...NOTICES().matchAll(/(?<!adapted from the\s+)npm package\s+\[`([^`]+)`\]/g)].map((match) => match[1] ?? ''));
}

/** The packages whose code the project copied and changed, each named as «code adapted from the npm package [`name`](url)». */
function adaptedInNotices(): Set<string> {
  return new Set([...NOTICES().matchAll(/adapted from the\s+npm package\s+\[`([^`]+)`\]/g)].map((match) => match[1] ?? ''));
}

/** The packages a source file under src/ says it adapted code from: «adapted from the npm package `name`». */
function adaptedInSources(): Set<string> {
  const found = new Set<string>();
  const files = readdirSync(join(root, 'src'), { recursive: true, encoding: 'utf8' }).filter((file) => file.endsWith('.ts'));
  for (const file of files) {
    for (const match of readFileSync(join(root, 'src', file), 'utf8').matchAll(/adapted from the\s+(?:\/\/|\*)?\s*npm package `([^`]+)`/g)) {
      found.add(match[1] ?? '');
    }
  }
  return found;
}

describe('THIRD-PARTY-NOTICES.md', () => {
  it('covers exactly the third-party packages that ship in dist/', async () => {
    const shipped = [...(await shippedPackages())].sort();
    expect([...noticedPackages()].sort()).toEqual(shipped);
  }, 60_000);

  it('carries a notice for each package whose code a source file adapted, as MIT and the like require of copied code', () => {
    expect([...adaptedInNotices()].sort()).toEqual([...adaptedInSources()].sort());
  });
});
