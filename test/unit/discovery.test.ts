import { beforeAll, describe, expect, it } from 'vitest';
import type { Parser } from 'web-tree-sitter';
import { findTests as findTestsWith } from '../../src/discovery/findTests';
import { loadPhpParser } from '../../src/discovery/phpParser';

let parser: Parser;

beforeAll(async () => {
  parser = await loadPhpParser({
    runtimeDirectory: 'node_modules/web-tree-sitter',
    grammar: 'node_modules/tree-sitter-php/tree-sitter-php.wasm',
  });
});

function findTests(source: string) {
  return findTestsWith(source, parser);
}

function names(source: string): string[] {
  const found = findTests(source);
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

  it('takes every public instance method of a class marked with #[Test]', () => {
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

  it('takes public test* methods by convention', () => {
    const source = `<?php
class LegacyTest
{
    public function testSomething(): void {}
    private function testHidden(): void {}
    public function other(): void {}
}
`;
    expect(names(source)).toEqual(['\\LegacyTest', '\\LegacyTest::testSomething']);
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
    expect(names(source)).toEqual(['\\FooTest']);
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

  it('finds a #[TestRectorFixtures] class as a whole case without its methods', () => {
    const source = `<?php
use Testo\\Bridge\\Rector\\Testing\\TestRectorFixtures;

#[TestRectorFixtures(__DIR__ . '/Fixture')]
final class RenameRule
{
    public function refactor(): void {}
}
`;
    expect(names(source)).toEqual(['\\RenameRule']);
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

  it('still finds the tests around a statement missing its semicolon', () => {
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
    expect(names(source)).toEqual(['\\EditedTest', '\\EditedTest::halfWritten', '\\EditedTest::complete']);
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
