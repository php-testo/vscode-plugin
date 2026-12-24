<?php

declare(strict_types=1);

namespace Tests\Fixture;

use Testo\Data\DataProvider;
use Testo\Filter\Group;
use Testo\Test;

abstract class AbstractCases
{
    public static function cases(): iterable
    {
        yield [1];
        yield [2];
    }

    #[Test]
    #[DataProvider('cases')]
    public function checks(): void {}
}

#[Group('first')]
final class CasesFirst extends AbstractCases
{
    public static function cases(): iterable
    {
        yield [3];
    }
}

#[Group('second')]
final class CasesSecond extends AbstractCases {}
