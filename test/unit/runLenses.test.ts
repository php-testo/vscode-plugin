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
    return runLenses({ file, source, parser, config: undefined });
  }
  const reached = readTestoConfig({ runDirectory: ROOT, configFile, readFile, parser }).files;
  return runLenses({ file, source, parser, config: { configFile, reached } });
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

  it('shows nothing in a config the root config does not reach', () => {
    expect(lensesOf(`${ROOT}/unreached.php`)).toEqual([]);
  });

  it('runs no required module as a whole, only its suites through the root config', () => {
    const app = `${ROOT}/module/app.php`;
    expect(lensesOf(`${ROOT}/module/testo.php`, app)).toEqual([
      { line: 6, title: 'Run suite Module', scope: { kind: 'suite', config: app, suite: 'Module' } },
    ]);
    expect(lensesOf(app, app)).toEqual([{ line: 4, title: 'Run all', scope: { kind: 'config', config: app } }]);
  });
});
