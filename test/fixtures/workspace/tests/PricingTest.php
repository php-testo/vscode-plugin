<?php

declare(strict_types=1);

namespace Fixture\Tests;

use Fixture\Pricing;
use Testo\Assert;
use Testo\Test;

final class PricingTest
{
    #[Test]
    public function multipliesPriceByQuantity(): void
    {
        Assert::same((new Pricing())->total(3, 4), 12);
    }

    #[Test]
    public function takesThePercentOff(): void
    {
        Assert::same((new Pricing())->discounted(1000, 25), 750);
    }
}
