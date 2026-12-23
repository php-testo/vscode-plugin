<?php

declare(strict_types=1);

namespace Fixture\Tests;

use Testo\Assert;
use Testo\Data\DataProvider;
use Testo\Test;

final class DataProviderTest
{
    #[Test]
    #[DataProvider('pairs')]
    public function doubles(int $value, int $expected): void
    {
        Assert::same($value * 2, $expected);
    }

    public static function pairs(): iterable
    {
        yield 'one' => [1, 2];
        yield 'two' => [2, 4];
    }
}
