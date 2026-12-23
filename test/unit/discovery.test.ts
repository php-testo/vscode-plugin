import { beforeAll, describe, expect, it } from 'vitest';
import type { Parser } from 'web-tree-sitter';
import { readFileSync } from 'node:fs';
import { findTests as findTestsWith, type DiscoveryRules } from '../../src/discovery/findTests';
import { loadPhpParser } from '../../src/discovery/phpParser';
import { renderTree } from './foundTree';

let parser: Parser;

beforeAll(async () => {
  parser = await loadPhpParser({
    runtimeDirectory: 'node_modules/web-tree-sitter',
    grammar: 'node_modules/tree-sitter-php/tree-sitter-php.wasm',
  });
});

function findTests(source: string, rules?: DiscoveryRules) {
  return findTestsWith(source, parser, rules);
}

function names(source: string, rules?: DiscoveryRules): string[] {
  const found = findTests(source, rules);
  return [
    ...found.classes.flatMap((cls) => [cls.fqn, ...cls.methods.map((method) => `${cls.fqn}::${method.name}`)]),
    ...found.functions.map((fn) => fn.fqn),
  ];
}

describe('findTests', () => {
  it('finds methods marked with #[Test] through an import', () => {
    const source = `<?php
namespace Tests\\Unit;

use Testo\\Test;

final class CalculatorTest
{
    #[Test]
    public function adds(): void {}

    public function helper(): int { return 1; }
}
`;
    expect(names(source)).toEqual(['\\Tests\\Unit\\CalculatorTest', '\\Tests\\Unit\\CalculatorTest::adds']);
  });

  it('takes the public void methods of a class marked with #[Test]', () => {
    const source = `<?php
namespace App;

use Testo\\Test;
use Testo\\Bench;

#[Test]
final class Suite
{
    public function first(): void {}
    function second(): void {}
    protected function hidden(): void {}
    private function secret(): void {}
    public static function provider(): iterable { yield [1]; }
    public function __construct() {}
    #[Bench]
    public function speed(): void {}
}
`;
    expect(names(source)).toEqual(['\\App\\Suite', '\\App\\Suite::first', '\\App\\Suite::second', '\\App\\Suite::speed']);
  });

  it('takes public test* methods only while the naming convention is on', () => {
    const source = `<?php
class LegacyTest
{
    public function testSomething(): void {}
    private function testHidden(): void {}
    public function other(): void {}
}
`;
    const convention = { caseSuffix: 'Test', testPrefix: 'test', allowPrivate: false };
    expect(names(source)).toEqual([]);
    expect(names(source, { convention })).toEqual(['\\LegacyTest', '\\LegacyTest::testSomething']);
  });

  it('finds free functions marked with #[Test] or #[TestInline]', () => {
    const source = `<?php
declare(strict_types=1);

namespace Tests;

use Testo\\Test;
use Testo\\Inline\\TestInline;

#[Test]
function itWorks(): void {}

#[TestInline([1, 2], 3)]
#[TestInline([2, 2], 4)]
function sum(int $a, int $b): int { return $a + $b; }

function notATest(): void {}
`;
    expect(names(source)).toEqual(['\\Tests\\itWorks', '\\Tests\\sum']);
  });

  it('resolves fully qualified, aliased and namespace-relative attribute names', () => {
    const source = `<?php
namespace Testo;

use Testo\\Test as Check;
use Testo\\{Bench, Inline\\TestInline};

class A
{
    #[\\Testo\\Test] public function full(): void {}
    #[Check] public function aliased(): void {}
    #[Test] public function sameNamespace(): void {}
    #[TestInline(1)] public function grouped(): void {}
    #[Bench(calls: 10)] public function bench(): void {}
}
`;
    expect(names(source)).toEqual([
      '\\Testo\\A',
      '\\Testo\\A::full',
      '\\Testo\\A::aliased',
      '\\Testo\\A::sameNamespace',
      '\\Testo\\A::grouped',
      '\\Testo\\A::bench',
    ]);
  });

  it('ignores test attributes of another framework with the same short name', () => {
    const source = `<?php
use PHPUnit\\Framework\\Attributes\\Test;

class FooTest extends TestCase
{
    #[Test]
    public function phpunit(): void {}
}
`;
    expect(names(source)).toEqual([]);
  });

  it('reads several attributes in one group and on separate lines', () => {
    const source = `<?php
use Testo\\Test;
use Testo\\Filter\\Group;

class B
{
    #[Group('slow'), Test]
    public function grouped(): void {}

    #[Group('a')]
    #[Test]
    public function stacked(): void {}
}
`;
    expect(names(source)).toEqual(['\\B', '\\B::grouped', '\\B::stacked']);
  });

  it('skips abstract classes, interfaces, traits and anonymous classes', () => {
    const source = `<?php
use Testo\\Test;

#[Test]
abstract class Base { public function inherited(): void {} }

interface Contract { #[Test] public function declared(): void; }

trait Helpers { #[Test] public function mixedIn(): void {} }

$x = new class { #[Test] public function anonymous(): void {} };
`;
    expect(names(source)).toEqual([]);
  });

  it('is not misled by comments, strings and heredocs', () => {
    const source = `<?php
use Testo\\Test;

/* class Fake { #[Test] public function no(): void {} } */
// #[Test] function alsoNo() {}
# class Hashed {}
$s = 'class Quoted { #[Test] function q() {} }';
$d = "{$s} class Double {";
$h = <<<EOT
class Heredoc {
EOT;
$n = <<<'EOT'
  }}} class Nowdoc {
  EOT;

final class Real
{
    #[Test]
    public function yes(): void { $f = function () {}; $g = fn() => 1; $this->class = 1; }
}
`;
    expect(names(source)).toEqual(['\\Real', '\\Real::yes']);
  });

  it('handles braced namespaces', () => {
    const source = `<?php
namespace First {
    use Testo\\Test;
    #[Test] function one(): void {}
}
namespace Second {
    #[\\Testo\\Test] function two(): void {}
}
`;
    expect(names(source)).toEqual(['\\First\\one', '\\Second\\two']);
  });

  it('finds a #[TestRectorFixtures] class as a whole case only while RectorTestingPlugin is on', () => {
    const source = `<?php
use Testo\\Bridge\\Rector\\Testing\\TestRectorFixtures;

#[TestRectorFixtures(__DIR__ . '/Fixture')]
final class RenameRule
{
    public function refactor(): void {}
}
`;
    expect(names(source)).toEqual([]);
    expect(names(source, { rectorFixtures: true })).toEqual(['\\RenameRule']);
    expect(findTests(source, { rectorFixtures: true }).classes[0]?.runType).toBe('rector-fixture');
  });

  it('reports zero-based lines of names and the end of each body', () => {
    const source = `<?php
use Testo\\Test;

final class LinesTest
{
    #[Test]
    public function first(): void
    {
    }
}

#[Test]
function free(): void {}
`;
    const found = findTests(source);
    expect(found.classes[0]).toMatchObject({ line: 3, endLine: 9 });
    expect(found.classes[0]?.methods[0]).toMatchObject({ line: 6, endLine: 8 });
    expect(found.functions[0]).toMatchObject({ line: 12, endLine: 12 });
  });

  it('still finds the tests around a method that holds a syntax error, but not that method (criterion 12)', () => {
    const source = `<?php
use Testo\\Test;

final class EditedTest
{
    #[Test]
    public function halfWritten(): void
    {
        $x = foo()
    }

    #[Test]
    public function complete(): void {}
}
`;
    expect(names(source)).toEqual(['\\EditedTest', '\\EditedTest::complete']);
  });

  it('ignores text outside the PHP tags', () => {
    const source = `<html>class Html { function testX() {} }</html>
<?php
use Testo\\Test;
#[Test] function inside(): void {}
?>
<p>class After {}</p>
`;
    expect(names(source)).toEqual(['\\inside']);
  });
});

/** The item tree of a file of `test/fixtures/discovery/`, as {@link renderTree} gives it. */
function treeOf(file: string, rules?: DiscoveryRules): string[] {
  return renderTree(findTests(readFileSync(`test/fixtures/discovery/${file}`, 'utf8'), rules));
}

describe('findTests under Testo rules (spec S2, criteria 1-12)', () => {
  it('lists the public void and never methods of a class-level #[Test], static ones too, but no lifecycle hook', () => {
    expect(treeOf('ClassLevel.php')).toEqual([
      '\\Cases\\ClassLevel L11',
      '  first L13 #unit',
      '  second L14 #unit',
      '  staticOne L15 #unit',
      '  speed L25 #unit',
      '    @test "test" L25',
      '    @bench "bench" L24',
      '  grouped L27 #slow #db #unit',
    ]);
  });

  it('lists inline tests and benches whatever their visibility, with a child per attribute and per kind', () => {
    expect(treeOf('Inline.php')).toEqual([
      '\\Cases\\Inline L8',
      '  single L11',
      '  twice L15',
      '    :0:0@inline "Dataset #0 [0]" L13',
      '    :1:0@inline "Dataset #1 [1]" L14',
      '  everything L21',
      '    @test "test" L21',
      '    @inline "inline" L18',
      '    @bench "bench" L19',
      '      :0:0@bench "Dataset #0 [0]" L19',
      '      :1:0@bench "Dataset #1 [1]" L20',
      '\\Cases\\benched L27',
      '\\Cases\\inlined L31',
      '  :0:0@inline "Dataset #0 [0]" L29',
      '  :1:0@inline "Dataset #1 [1]" L30',
    ]);
  });

  it('lists the data sets it can count: direct yields, one literal return, each #[DataSet]', () => {
    expect(treeOf('Data.php')).toEqual([
      '\\Cases\\Data L9',
      // A yield in a loop: the data sets appear after a run.
      '  fromLoop L13',
      '  mixed L21',
      `    :0 "DataProvider('literal')" L16`,
      '      :0:0@test "Dataset #0 [one]" L57',
      '      :0:1@test "Dataset #1 [0]" L58',
      `    :1 "DataSet([5], 'five')" L17`,
      '      :1:0@test "Dataset #0 [five]" L17',
      `    :2 "DataProvider([self::class, 'literal'])" L18`,
      '      :2:0@test "Dataset #0 [one]" L57',
      '      :2:1@test "Dataset #1 [0]" L58',
      // Not static: no provider.
      `    :3 "DataProvider([Data::class, 'instance'])" L19`,
      `    :4 "DataZip(new DataProvider('literal'), new DataProvider('literal'))" L20`,
      '  fromFunction L25',
      '    :0:0@test "Dataset #0 [first]" L81',
      '    :0:1@test "Dataset #1 [0]" L82',
      '  fromYieldFrom L29',
      '  fromSpread L33',
      '  fromInstance L37',
      '    :0:0@test "Dataset #0 [0]" L64',
      '  oneSet L41',
      '    :0:0@test "Dataset #0 [0]" L40',
      '  fromNothing L45',
    ]);
  });

  it('leaves out the declarations that hold a syntax error', () => {
    expect(treeOf('Broken.php')).toEqual(['\\Broken L4', '  fine L7', '  afterBroken L13', '\\freeFine L17']);
  });

  // Checklist c2: IDEA takes a class-level #[TestInline] like #[Test] (mixin.kt:52). Testo declares TestInline for
  // methods and functions only (TestInline.php:66) and InlineFinder reads method attributes (InlineFinder.php:59).
  it('takes no method as a test because of a class-level #[TestInline]', () => {
    const source = `<?php
use Testo\\Inline\\TestInline;

#[TestInline([1])]
final class InlineOnClass
{
    public function first(): void {}
}
`;
    expect(names(source)).toEqual([]);
  });

  it('follows the naming convention as configured', () => {
    expect(treeOf('Convention.php')).toEqual([]);
    expect(treeOf('Convention.php', { convention: { caseSuffix: 'Test', testPrefix: 'test', allowPrivate: false } })).toEqual(
      ['\\testFree L22'],
    );
    expect(treeOf('Convention.php', { convention: { caseSuffix: 'Check', testPrefix: 'test', allowPrivate: true } })).toEqual(
      ['\\OrderCheck L2', '  testPlaced L4', '  testHidden L5', '\\testFree L22'],
    );
  });
});
