<?php
namespace Cases;

use Testo\Test;
use Testo\Bench;
use Testo\Lifecycle\BeforeTest;
use Testo\Filter\Group;

#[Test]
#[Group('unit')]
final class ClassLevel
{
    public function first(): void {}
    function second(): VOID {}
    public static function staticOne(): never {}
    protected function hidden(): void {}
    public function returnsInt(): int { return 1; }
    public function noType() {}
    #[BeforeTest]
    public function setUp(): void {}
    #[\Testo\Lifecycle\AfterClass]
    #[Test]
    public static function tearDown(): void {}
    #[Bench(callables: [])]
    public function speed(): void {}
    #[Group('slow', '', ' ', "db")]
    public function grouped(): void {}
}

#[Test]
abstract class AbstractLevel
{
    public function skipped(): void {}
}
