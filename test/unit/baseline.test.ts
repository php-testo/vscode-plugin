import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import type { Parser } from 'web-tree-sitter';
import { findTests, type DiscoveryRules } from '../../src/discovery/findTests';
import { loadPhpParser } from '../../src/discovery/phpParser';
import { renderTree } from './foundTree';

/**
 * The project of the IDEA plugin's baseline tests (`test/fixtures/baseline/`). Lines are those of the plugin's gutter
 * baseline (`testData/baseline/gutter.txt`). Where the items differ from IDEA's, Testo's rules decided (spec S2, Q1):
 * `test*` methods count only under `NamingConventionPlugin`, a `#[DataProvider]` alone makes no test, and abstract
 * classes and inherited tests wait for the workspace index (S2.3).
 */
const DEFAULT: Record<string, string[]> = {
  'tests/CalcTest.php': [
    '\\App\\CalcTest L10',
    '  adds L13',
    '  median L18',
    `    :0 "DataProvider('cases')" L16`,
    '      :0:0@test "Dataset #0 [0]" L25',
    '      :0:1@test "Dataset #1 [1]" L26',
    `    :1 "DataProvider('moreCases')" L17`,
    '      :1:0@test "Dataset #0 [0]" L32',
    '  sumBench L41',
    '  inlineSum L45',
    '    :0:0@inline "Dataset #0 [0]" L43',
    '    :1:0@inline "Dataset #1 [1]" L44',
  ],
  'tests/SharedProviderTest.php': [
    '\\App\\SharedProviderTest L6',
    '  first L10',
    '    :0:0@test "Dataset #0 [0]" L18',
    '  second L14',
    '    :0:0@test "Dataset #0 [0]" L18',
  ],
  'tests/CaseTest.php': ['\\App\\CaseTest L5', '  itWorks L7', '  benchIt L10', '    @test "test" L10', '    @bench "bench" L9'],
  // A Rector case needs `RectorTestingPlugin` in the suite.
  'tests/Rector/SomeRector.php': [],
  'tests/Base/AbstractBaseTest.php': [],
  'tests/Base/ConcreteTest.php': [],
  'tests/functions.php': ['\\App\\medianOf L5', '\\App\\groupedFunction L9 #fn'],
  'tests/UserTest.php': [],
  'tests/PhpUnitStyleTest.php': [],
  'stubs/TestCase.php': [],
  'src/Calculator.php': [],
  'testo.php': [],
};

/** What changes with `new NamingConventionPlugin()` and `new RectorTestingPlugin()` in the suite. */
const WITH_PLUGINS: Record<string, string[]> = {
  'tests/CalcTest.php': [
    ...(DEFAULT['tests/CalcTest.php'] ?? []),
    '  testGrouped L48 #db #slow',
    '  testUngrouped L51',
  ],
  'tests/Rector/SomeRector.php': ['\\App\\Rector\\SomeRector L5 type=rector-fixture'],
  'tests/UserTest.php': ['\\UserTest L2', '  testSomething L4'],
  'tests/PhpUnitStyleTest.php': ['\\PhpUnitStyleTest L2', '  testSomething L4'],
};

const PLUGINS: DiscoveryRules = {
  convention: { caseSuffix: 'Test', testPrefix: 'test', allowPrivate: false },
  rectorFixtures: true,
};

let parser: Parser;

beforeAll(async () => {
  parser = await loadPhpParser({
    runtimeDirectory: 'node_modules/web-tree-sitter',
    grammar: 'node_modules/tree-sitter-php/tree-sitter-php.wasm',
  });
});

function treeOf(path: string, rules?: DiscoveryRules): string[] {
  return renderTree(findTests(readFileSync(`test/fixtures/baseline/${path}`, 'utf8'), parser, rules));
}

describe('the IDEA plugin baseline project', () => {
  it.each(Object.entries(DEFAULT))('%s', (path, expected) => {
    expect(treeOf(path)).toEqual(expected);
  });

  it.each(Object.entries({ ...DEFAULT, ...WITH_PLUGINS }))('%s with the convention and Rector plugins', (path, expected) => {
    expect(treeOf(path, PLUGINS)).toEqual(expected);
  });
});
