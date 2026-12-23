<?php

declare(strict_types=1);

namespace Tests\Fixture;

use Testo\Filter\Group;

trait TaggedTrait
{
    #[Group('trait-group')]
    public function fromTrait(): void {}
}
