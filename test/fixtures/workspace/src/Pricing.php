<?php

declare(strict_types=1);

namespace Fixture;

final class Pricing
{
    public function total(int $price, int $quantity): int
    {
        return $price * $quantity;
    }

    public function discounted(int $total, int $percent): int
    {
        return $total - intdiv($total * $percent, 100);
    }
}
