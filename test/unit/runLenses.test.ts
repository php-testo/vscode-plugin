import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import type { Parser } from 'web-tree-sitter';
import { loadPhpParser } from '../../src/discovery/phpParser';
import { runLenses, type RunLens } from '../../src/discovery/runLenses';
import { readTestoConfig } from '../../src/discovery/testoConfig';
import { normalizePath } from '../../src/testo/locationHint';

const ROOT = normalizePath(resolve('test/fixtures/lenses'));

let parser: Parser;

beforeAll(async () => {
  parser = await loadPhpParser({
    runtimeDirectory: 'node_modules/web-tree-sitter',
    grammar: 'node_modules/tree-sitter-php/tree-sitter-php.wasm',
  });
});

function readFile(path: string): string | undefined {
  try {
    return readFileSync(path, 'utf8');
  } catch {
    return undefined;
  }
}

/** The lenses of [file] with [configFile] as the Testo config, read the way discovery reads it; null: no config file. */
function lensesOf(file: string, configFile: string | null = `${ROOT}/testo.php`): RunLens[] {
  const source = readFile(file) ?? '';
  if (configFile === null) {
    return runLenses({ file, source, parser, runDirectory: ROOT, config: undefined });
  }
  const reached = readTestoConfig({ runDirectory: ROOT, configFile, readFile, parser }).files;
  return runLenses({ file, source, parser, runDirectory: ROOT, config: { configFile, reached } });
}

describe('runLenses: #[Group] (spec S2, criterion 29)', () => {
  it('runs the literal names of each Testo #[Group], and nothing for a group without one', () => {
    expect(lensesOf(`${ROOT}/Grouped.php`)).toEqual([
      { line: 7, title: 'Run group db, slow', scope: { kind: 'group', groups: ['db', 'slow'] } },
      { line: 11, title: 'Run group a b', scope: { kind: 'group', groups: ['a b'] } },
      { line: 28, title: 'Run group fn', scope: { kind: 'group', groups: ['fn'] } },
    ]);
  });

  it('shows group lenses with no config file at all', () => {
    expect(lensesOf(`${ROOT}/Grouped.php`, null)).toHaveLength(3);
  });
});

describe('runLenses: the config file (spec S2, criteria 30 and 31)', () => {
  const config = `${ROOT}/testo.php`;

  it('runs the root config and each suite with a literal name in it', () => {
    expect(lensesOf(config)).toEqual([
      { line: 5, title: 'Run all', scope: { kind: 'config', config } },
      { line: 7, title: 'Run suite Unit', scope: { kind: 'suite', config, suite: 'Unit' } },
      { line: 8, title: 'Run suite Feature', scope: { kind: 'suite', config, suite: 'Feature' } },
    ]);
  });

  it('runs a suite of a file the config requires through the root config', () => {
    const listed = `${ROOT}/listed.php`;
    expect(lensesOf(`${ROOT}/suites.php`, listed)).toEqual([
      { line: 5, title: 'Run suite Required', scope: { kind: 'suite', config: listed, suite: 'Required' } },
    ]);
  });

  it('shows no lens for a suite without a literal name', () => {
    expect(lensesOf(config).map((lens) => lens.line)).not.toContain(9);
  });
});

// Spec S19, criteria 1-4: IDEA runs every config file as itself (K:launch/TestoRunContexts.kt:62-75).
describe('runLenses: every Testo config file (spec S19)', () => {
  it('runs a config the root config does not reach, and its suites, with that file as --config', () => {
    const unreached = `${ROOT}/unreached.php`;
    expect(lensesOf(unreached)).toEqual([
      { line: 5, title: 'Run all', scope: { kind: 'config', config: unreached } },
      { line: 6, title: 'Run suite Unreached', scope: { kind: 'suite', config: unreached, suite: 'Unreached' } },
    ]);
  });

  it('runs a config file in a folder with no config file of its own', () => {
    const unreached = `${ROOT}/unreached.php`;
    expect(lensesOf(unreached, null).map((lens) => lens.title)).toEqual(['Run all', 'Run suite Unreached']);
  });

  it('runs a required module as a whole and its suites with its own file, and the root config as before', () => {
    const app = `${ROOT}/module/app.php`;
    const module = `${ROOT}/module/testo.php`;
    expect(lensesOf(module, app)).toEqual([
      { line: 5, title: 'Run all', scope: { kind: 'config', config: module } },
      { line: 6, title: 'Run suite Module', scope: { kind: 'suite', config: module, suite: 'Module' } },
    ]);
    expect(lensesOf(app, app)).toEqual([{ line: 4, title: 'Run all', scope: { kind: 'config', config: app } }]);
  });

  it('runs no file under the vendor/ of the run directory as itself, such as a test that builds a config', () => {
    expect(lensesOf(`${ROOT}/vendor/acme/tests/ConfigTest.php`)).toEqual([]);
    expect(lensesOf(`${ROOT}/vendor/acme/tests/ConfigTest.php`, null)).toEqual([]);
  });

  it('runs the suites of a vendor/ file the folder config reaches through that config, with no «Run all»', () => {
    const vendored = `${ROOT}/vendored.php`;
    expect(lensesOf(`${ROOT}/vendor/acme/suites.php`, vendored)).toEqual([
      { line: 8, title: 'Run suite Acme', scope: { kind: 'suite', config: vendored, suite: 'Acme' } },
    ]);
  });

  it('shows no lens in a list of suites the folder config does not reach', () => {
    expect(lensesOf(`${ROOT}/orphan.php`)).toEqual([]);
    expect(lensesOf(`${ROOT}/orphan.php`, null)).toEqual([]);
  });
});
