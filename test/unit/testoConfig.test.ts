import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import type { Parser } from 'web-tree-sitter';
import { loadPhpParser } from '../../src/discovery/phpParser';
import { configCandidateOf, configFileOf, isConfigPath, readTestoConfig, rulesForFile, type TestoSuites } from '../../src/discovery/testoConfig';
import { normalizePath } from '../../src/testo/locationHint';

const ROOT = normalizePath(resolve('test/fixtures/config'));
const DEFAULT_CONVENTION = { caseSuffix: 'Test', testPrefix: 'test', allowPrivate: false };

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

function read(runDirectory: string, configFile: string | undefined): TestoSuites {
  return readTestoConfig({ runDirectory, configFile, readFile, parser });
}

describe('readTestoConfig (spec S2, assumptions 5 and 6)', () => {
  it('reads suite locations, the convention and Rector plugins per suite, and excludes', () => {
    const suites = read(`${ROOT}/plugins`, `${ROOT}/plugins/testo.php`);
    const rules = (path: string) => rulesForFile(`${ROOT}/plugins/${path}`, suites);
    expect(rules('tests/unit/OrderCase.php')).toEqual({
      convention: { caseSuffix: 'Case', testPrefix: 'test', allowPrivate: true },
    });
    expect(rules('tests/Single.php')).toEqual({ convention: { caseSuffix: 'Case', testPrefix: 'test', allowPrivate: true } });
    expect(rules('tests/feature/deep/A.php')).toEqual({});
    expect(rules('rector/SomeRector.php')).toEqual({ rectorFixtures: true });
    // Outside every suite location: Testo never scans it.
    expect(rules('tests/Other.php')).toBeUndefined();
    expect(rules('tests/unitary/A.php')).toBeUndefined();
    expect(rules('rector/Fixture/a.php')).toBeUndefined();
    expect(rules('src/A.php')).toBeUndefined();
  });

  it('follows a required list of suites and applies the root plugins to every suite', () => {
    const suites = read(`${ROOT}/required`, `${ROOT}/required/testo.php`);
    const convention = { caseSuffix: 'Spec', testPrefix: 'it', allowPrivate: false };
    expect(rulesForFile(`${ROOT}/required/a/A.php`, suites)).toEqual({ convention });
    expect(rulesForFile(`${ROOT}/required/b/B.php`, suites)).toEqual({ convention });
    expect(rulesForFile(`${ROOT}/required/c/C.php`, suites)).toBeUndefined();
    expect(suites.files).toEqual([`${ROOT}/required/testo.php`, `${ROOT}/required/suites.php`]);
  });

  it("takes the suites of a required module's config but not its plugins", () => {
    // The run directory is the fixture root, so the relative require resolves against it.
    const suites = read(ROOT, `${ROOT}/module/testo.php`);
    expect(suites.files).toEqual([`${ROOT}/module/testo.php`]);
    const viaRunDirectory = read(`${ROOT}/module`, `${ROOT}/module/testo.php`);
    expect(rulesForFile(`${ROOT}/module/modules/x/tests/ATest.php`, viaRunDirectory)).toEqual({});
    expect(rulesForFile(`${ROOT}/module/tests/ATest.php`, viaRunDirectory)).toBeUndefined();
  });

  it('scans tests/ under the run directory with no suites argument and with no config file', () => {
    for (const suites of [read(`${ROOT}/defaults`, `${ROOT}/defaults/testo.php`), read(`${ROOT}/defaults`, undefined)]) {
      expect(rulesForFile(`${ROOT}/defaults/tests/A.php`, suites)).toEqual({});
      expect(rulesForFile(`${ROOT}/defaults/src/A.php`, suites)).toBeUndefined();
    }
  });

  // #591: `include` is a PHP keyword, which the grammar reads as an include expression when it names an argument.
  it('reads a FinderConfig whose include is a named argument, and leaves a copy in a tool folder outside', () => {
    const suites = read(`${ROOT}/named`, `${ROOT}/named/testo.php`);
    const rules = (path: string) => rulesForFile(`${ROOT}/named/${path}`, suites);
    expect(rules('src/Client.php')).toEqual({});
    expect(rules('tests/Unit/ClientTest.php')).toEqual({});
    expect(rules('tests/Acceptance/CallTest.php')).toEqual({});
    expect(rules('tests/Tight/ATest.php')).toEqual({});
    expect(rules('tests/Commented/ATest.php')).toEqual({});
    expect(rules('tests/Unit/Stub/FakeTest.php')).toBeUndefined();
    expect(rules('.trunk/tmp/trunk/2wnawlh/tests/Unit/ClientTest.php')).toBeUndefined();
    expect(rules('.trunk/tmp/trunk/2wnawlh/testo.php')).toBeUndefined();
  });

  it('takes the whole workspace when a suite is built in code', () => {
    const suites = read(`${ROOT}/../baseline`, `${ROOT}/../baseline/testo.php`);
    expect(rulesForFile(`${ROOT}/../baseline/src/Calculator.php`, suites)).toEqual({});
    expect(rulesForFile('/anywhere/else.php', suites)).toEqual({});
  });

  it('takes the whole workspace when the config file cannot be read', () => {
    expect(rulesForFile('/p/x.php', read('/p', '/p/missing.php'))).toEqual({});
  });

  // #591: with no suites known, a file that files.exclude hides is no test file.
  it('leaves out a hidden file when the whole workspace is taken, and only then', () => {
    const hidden = (path: string) => path.includes('/.trunk/');
    const workspace = read(`${ROOT}/../baseline`, `${ROOT}/../baseline/testo.php`);
    expect(rulesForFile(`${ROOT}/../baseline/.trunk/tmp/CalculatorTest.php`, workspace, hidden)).toBeUndefined();
    expect(rulesForFile(`${ROOT}/../baseline/src/Calculator.php`, workspace, hidden)).toEqual({});
    const suites = read(`${ROOT}/named`, `${ROOT}/named/testo.php`);
    expect(rulesForFile(`${ROOT}/named/tests/Unit/ClientTest.php`, suites, () => true)).toEqual({});
  });

  it('keeps the default convention values when the plugin is created with no arguments', () => {
    const suites = read(`${ROOT}/module`, `${ROOT}/module/modules/x/testo.php`);
    expect(rulesForFile(`${ROOT}/module/modules/x/tests/ATest.php`, suites)).toEqual({ convention: DEFAULT_CONVENTION });
  });
});

describe('suite names (spec S20, criterion 6)', () => {
  it('lists the literal names of the root config, by position or name:, in config order', () => {
    expect(read(`${ROOT}/plugins`, `${ROOT}/plugins/testo.php`).suiteNames).toEqual(['Unit', 'Feature', 'Rector']);
  });

  it('lists the names of a required list of suites', () => {
    expect(read(`${ROOT}/required`, `${ROOT}/required/testo.php`).suiteNames).toEqual(['A', 'B']);
  });

  it("lists the names of a required module's suites", () => {
    expect(read(`${ROOT}/module`, `${ROOT}/module/testo.php`).suiteNames).toEqual(['X']);
  });

  it('lists a spread list in place and a repeated name once', () => {
    expect(read(`${ROOT}/names`, `${ROOT}/names/testo.php`).suiteNames).toEqual(['Unit', 'Feature']);
  });

  it('leaves out a name built in code, and keeps the literal ones when the whole workspace is taken', () => {
    const suites = read(`${ROOT}/../baseline`, `${ROOT}/../baseline/testo.php`);
    expect(suites.suites).toBeUndefined();
    expect(suites.suiteNames).toEqual(['Unit']);
  });

  it('has no names with no config file or no suites argument', () => {
    expect(read(`${ROOT}/defaults`, undefined).suiteNames).toEqual([]);
    expect(read(`${ROOT}/defaults`, `${ROOT}/defaults/testo.php`).suiteNames).toEqual([]);
  });
});

describe('configFileOf', () => {
  it('takes the configured file, else testo.php of the run directory when it exists, else none', () => {
    expect(configFileOf({ runDirectory: '/p', config: 'conf/t.php', exists: () => false })).toBe('/p/conf/t.php');
    expect(configFileOf({ runDirectory: '/p', config: 'c:/x/t.php', exists: () => false })).toBe('c:/x/t.php');
    expect(configFileOf({ runDirectory: '/p', exists: (path) => path === '/p/testo.php' })).toBe('/p/testo.php');
    expect(configFileOf({ runDirectory: '/p', exists: () => false })).toBeUndefined();
  });
});

describe('configCandidateOf', () => {
  it('takes the configured file, else testo.php of the run directory, whether it exists or not', () => {
    expect(configCandidateOf({ runDirectory: '/p', config: 'conf/t.php' })).toBe('/p/conf/t.php');
    expect(configCandidateOf({ runDirectory: 'D:\\p\\', config: undefined })).toBe('d:/p/testo.php');
  });
});

describe('isConfigPath', () => {
  const read = ['d:/p/testo.php', 'd:/p/suites.php'];

  it('is the file Testo would read as its config, there or not, or a file the reading required', () => {
    expect(isConfigPath('D:\\p\\testo.php', ['d:/p/testo.php'], [])).toBe(true);
    expect(isConfigPath('d:/p/conf/t.php', ['d:/p/conf/t.php'], [])).toBe(true);
    expect(isConfigPath('d:/p/suites.php', ['d:/p/testo.php'], read)).toBe(true);
  });

  // #591: Trunk writes copies of testo.php under .trunk/tmp while it lints.
  it('is not another testo.php of the workspace', () => {
    expect(isConfigPath('d:/p/.trunk/tmp/trunk/2wnawlh/testo.php', ['d:/p/testo.php'], read)).toBe(false);
    expect(isConfigPath('d:/p/modules/x/testo.php', ['d:/p/testo.php'], read)).toBe(false);
    expect(isConfigPath('d:/p/testo.php', ['d:/p/conf/t.php'], [])).toBe(false);
  });
});
