<?php
namespace App;

use Testo\Test;
use Testo\Bench;
use Testo\Data\DataProvider;
use Testo\Inline\TestInline;
use Testo\Filter\Group;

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
