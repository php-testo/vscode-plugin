<?php

declare(strict_types=1);

namespace Tests\Fixture;

final class ProvidedChild extends ProvidedBase
{
    public static function cases(): iterable
    {
        yield [1];
        yield 'two' => [2];
    }
}
