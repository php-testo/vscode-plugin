<?php

declare(strict_types=1);

namespace Tests\Fixture;

use Testo\Data\DataProvider;
use Testo\Test;

abstract class ProvidedBase
{
    #[Test]
    #[DataProvider('cases')]
    public function sums(): void {}
}
