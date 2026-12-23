<?php

declare(strict_types=1);

namespace Tests\Fixture;

use Testo\Data\DataProvider;
use Testo\Test;

final class UsesExternalProviders
{
    #[Test]
    #[DataProvider([Cases::class, 'pairs'])]
    #[DataProvider('Tests\Fixture\moreCases')]
    public function compares(): void {}
}
