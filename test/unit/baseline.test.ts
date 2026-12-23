import { readdirSync, readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import type { Parser } from 'web-tree-sitter';
import type { DiscoveryRules } from '../../src/discovery/findTests';
import { loadPhpParser } from '../../src/discovery/phpParser';
import { WorkspaceIndex } from '../../src/discovery/workspaceIndex';
import { renderTree } from './foundTree';

/**
 * The project of the IDEA plugin's baseline tests (`test/fixtures/baseline/`). Lines are those of the plugin's gutter
 * baseline (`testData/baseline/gutter.txt`). Where the items differ from IDEA's, Testo's rules decided (spec S2, Q1):
 * `test*` methods count only under `NamingConventionPlugin`, and a `#[DataProvider]` alone makes no test.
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
  // IDEA marks the abstract class and its method (gutter.txt:8-10), and the concrete class it runs in (:12).
  'tests/Base/AbstractBaseTest.php': [
    '\\App\\Base\\AbstractBaseTest L4 abstract',
    '  inherited L7 runs in tests/Base/ConcreteTest.php::\\App\\Base\\ConcreteTest',
  ],
  'tests/Base/ConcreteTest.php': ['\\App\\Base\\ConcreteTest L4', '  inherited L7 in tests/Base/AbstractBaseTest.php'],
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

const ROOT = 'test/fixtures/baseline';

let index: WorkspaceIndex;

beforeAll(async () => {
  const parser: Parser = await loadPhpParser({
    runtimeDirectory: 'node_modules/web-tree-sitter',
    grammar: 'node_modules/tree-sitter-php/tree-sitter-php.wasm',
  });
  index = new WorkspaceIndex(parser);
  for (const path of readdirSync(ROOT, { recursive: true, encoding: 'utf8' })) {
    if (path.endsWith('.php')) {
      index.set(path.replaceAll('\\', '/'), readFileSync(`${ROOT}/${path}`, 'utf8'));
    }
  }
});

/** The items of [path] in an index of the whole project, every file under the same [rules]. */
function treeOf(path: string, rules: DiscoveryRules = {}): string[] {
  return renderTree(index.testsOf(path, () => rules));
}

describe('the IDEA plugin baseline project', () => {
  it.each(Object.entries(DEFAULT))('%s', (path, expected) => {
    expect(treeOf(path)).toEqual(expected);
  });

  it.each(Object.entries({ ...DEFAULT, ...WITH_PLUGINS }))('%s with the convention and Rector plugins', (path, expected) => {
    expect(treeOf(path, PLUGINS)).toEqual(expected);
  });
});
