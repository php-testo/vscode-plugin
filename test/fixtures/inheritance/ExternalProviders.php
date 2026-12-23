<?php

declare(strict_types=1);

namespace Tests\Fixture;

final class Cases
{
    public static function pairs(): iterable
    {
        yield [1, 1];
    }
}

function moreCases(): array
{
    return [[1], [2]];
}
