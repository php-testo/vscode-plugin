<?php

declare(strict_types=1);

namespace Fixture\Tests;

use Testo\Assert;
use Testo\Skip;
use Testo\Test;

final class CalculatorTest
{
    #[Test, \Testo\Filter\Group('arithmetic')]
    public function adds(): void
    {
        Assert::same(1 + 1, 2);
    }

    #[Test]
    public function failsOnPurpose(): void
    {
        Assert::same(2 * 2, 5);
    }

    #[Skip('not ready yet')]
    #[Test]
    public function skipped(): void
    {
        Assert::same(1, 1);
    }
}
