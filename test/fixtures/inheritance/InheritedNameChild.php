<?php

declare(strict_types=1);

namespace Tests\Fixture;

use Testo\Test;

final class InheritedNameChild extends InheritedNameBase
{
    #[Test]
    public function childName(): void {}
}
