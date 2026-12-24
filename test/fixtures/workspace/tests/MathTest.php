<?php

declare(strict_types=1);

namespace Fixture\Tests;

use Testo\Assert;
use Testo\Test;

use function Fixture\sum;

final class MathTest
{
    #[Test]
    public function sumsTwoNumbers(): void
    {
        Assert::same(sum(2, 3), 5);
    }
}
