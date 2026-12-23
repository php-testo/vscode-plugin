<?php

declare(strict_types=1);

namespace Tests\Fixture;

use Testo\Filter\Group;

#[Group('base')]
abstract class BaseInheritedTest
{
    #[Group('proto')]
    public function inherited(): void {}
}
