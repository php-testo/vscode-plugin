<?php

declare(strict_types=1);

namespace Fixture;

use Testo\Inline\TestInline;

final class InlineMath
{
    #[TestInline([1, 2], 3)]
    #[TestInline([2, 2], 4)]
    public static function add(int $a, int $b): int
    {
        return $a + $b;
    }
}
