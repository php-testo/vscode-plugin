<?php

declare(strict_types=1);

namespace Tests\Fixture;

use Testo\Filter\Group;
use Testo\Test;

#[Test]
#[Group('child')]
final class InheritedGroupTest extends BaseInheritedTest
{
    use TaggedTrait;

    #[Group('own')]
    public function inherited(): void {}

    public function childOnly(): void {}
}
