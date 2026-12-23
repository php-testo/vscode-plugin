import { beforeAll, describe, expect, it } from 'vitest';
import type { Parser } from 'web-tree-sitter';
import { findTests } from '../../src/discovery/findTests';
import { loadPhpParser } from '../../src/discovery/phpParser';

/**
 * The project of the IDEA plugin's baseline tests (testo-plugin `BaselineFixture.kt`) and the tests its gutter baseline
 * (`testData/baseline/gutter.txt`) puts run icons on, limited to what one file shows: classes, methods and functions.
 * The abstract `AbstractBaseTest` gets its icons in IDEA through its inheritor in another file, so it is left out here.
 */
const FILES: Record<string, { source: string; tests: string[] }> = {
  'tests/CalcTest.php': {
    source: `<?php
namespace App;

use Testo\\Test;
use Testo\\Bench;
use Testo\\Data\\DataProvider;
use Testo\\Inline\\TestInline;
use Testo\\Filter\\Group;

final class CalcTest
{
    #[Test]
    public function adds(): void {}

    #[Test]
    #[DataProvider('cases')]
    #[DataProvider('moreCases')]
    public function median(int $a): void {}

    #[DataProvider('cases')]
    public function providedWithoutTest(int $a): void {}

    public static function cases(): iterable
    {
        yield [1];
        yield [2];
        return [];
    }

    public static function moreCases(): iterable
    {
        yield [3];
    }

    public static function unusedProvider(): iterable
    {
        yield [4];
    }

    #[Bench]
    public function sumBench(): void {}

    #[TestInline([1, 2])]
    #[TestInline([3, 4])]
    public static function inlineSum(int $a, int $b): int { return $a + $b; }

    #[Group('db', 'slow')]
    public function testGrouped(): void {}

    #[Group]
    public function testUngrouped(): void {}

    private function helper(): void {}
}
`,
    tests: [
      '\\App\\CalcTest',
      '\\App\\CalcTest::adds',
      '\\App\\CalcTest::median',
      '\\App\\CalcTest::sumBench',
      '\\App\\CalcTest::inlineSum',
      '\\App\\CalcTest::testGrouped',
      '\\App\\CalcTest::testUngrouped',
    ],
  },
  'tests/SharedProviderTest.php': {
    source: `<?php
namespace App;

use Testo\\Data\\DataProvider;

final class SharedProviderTest
{
    #[\\Testo\\Test]
    #[DataProvider('shared')]
    public function first(int $x): void {}

    #[\\Testo\\Test]
    #[DataProvider('shared')]
    public function second(int $x): void {}

    public static function shared(): iterable
    {
        yield [1];
    }
}
`,
    tests: ['\\App\\SharedProviderTest', '\\App\\SharedProviderTest::first', '\\App\\SharedProviderTest::second'],
  },
  'tests/CaseTest.php': {
    source: `<?php
namespace App;

#[\\Testo\\Test]
final class CaseTest
{
    public function itWorks(): void {}

    #[\\Testo\\Bench]
    public function benchIt(): void {}
}
`,
    tests: ['\\App\\CaseTest', '\\App\\CaseTest::itWorks', '\\App\\CaseTest::benchIt'],
  },
  'tests/Rector/SomeRector.php': {
    source: `<?php
namespace App\\Rector;

#[\\Testo\\Bridge\\Rector\\Testing\\TestRectorFixtures('SomeRector')]
final class SomeRector
{
    public function refactor(): void {}
}
`,
    tests: ['\\App\\Rector\\SomeRector'],
  },
  'tests/Base/AbstractBaseTest.php': {
    source: `<?php
namespace App\\Base;

abstract class AbstractBaseTest
{
    #[\\Testo\\Test]
    public function inherited(): void {}
}
`,
    tests: [],
  },
  'tests/Base/ConcreteTest.php': {
    source: `<?php
namespace App\\Base;

final class ConcreteTest extends AbstractBaseTest {}
`,
    tests: ['\\App\\Base\\ConcreteTest'],
  },
  'tests/functions.php': {
    source: `<?php
namespace App;

#[\\Testo\\Test]
function medianOf(): void {}

#[\\Testo\\Filter\\Group('fn')]
#[\\Testo\\Test]
function groupedFunction(): void {}

function helperFunction(): void {}
`,
    tests: ['\\App\\medianOf', '\\App\\groupedFunction'],
  },
  'tests/UserTest.php': {
    source: `<?php
class UserTest
{
    public function testSomething(): void {}
}
`,
    tests: ['\\UserTest', '\\UserTest::testSomething'],
  },
  'tests/PhpUnitStyleTest.php': {
    source: `<?php
final class PhpUnitStyleTest extends \\PHPUnit\\Framework\\TestCase
{
    public function testSomething(): void {}
}
`,
    tests: ['\\PhpUnitStyleTest', '\\PhpUnitStyleTest::testSomething'],
  },
  'stubs/TestCase.php': {
    source: `<?php
namespace PHPUnit\\Framework;

abstract class TestCase {}
`,
    tests: [],
  },
  'src/Calculator.php': {
    source: `<?php
namespace App;

final class Calculator
{
    public function add(int $a, int $b): int { return $a + $b; }
}
`,
    tests: [],
  },
};

let parser: Parser;

beforeAll(async () => {
  parser = await loadPhpParser({
    runtimeDirectory: 'node_modules/web-tree-sitter',
    grammar: 'node_modules/tree-sitter-php/tree-sitter-php.wasm',
  });
});

describe('the IDEA plugin baseline project', () => {
  it.each(Object.entries(FILES))('%s', (_path, file) => {
    const found = findTests(file.source, parser);
    expect([
      ...found.classes.flatMap((cls) => [cls.fqn, ...cls.methods.map((method) => `${cls.fqn}::${method.name}`)]),
      ...found.functions.map((fn) => fn.fqn),
    ]).toEqual(file.tests);
  });

  it('puts the class name on its declaration line, as the gutter baseline does', () => {
    const found = findTests(FILES['tests/CalcTest.php']?.source ?? '', parser);
    // gutter.txt: `10:13 CalcTest` and `13:21 adds`, one-based.
    expect(found.classes[0]?.line).toBe(9);
    expect(found.classes[0]?.methods[0]?.line).toBe(12);
  });
});
