<?php

declare(strict_types=1);

namespace Tests\Fixture;

use Testo\Test;

abstract class InheritedNameBase
{
    #[Test]
    public function inheritedName(): void {}

    #[Test]
    public function alsoInheritedName(): void {}
}
