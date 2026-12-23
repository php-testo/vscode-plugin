<?php

declare(strict_types=1);

namespace Tests\Fixture;

use Testo\Test;

abstract class AbstractShared
{
    #[Test]
    public function everywhere(): void {}

    public function onlyClassLevel(): void {}
}
