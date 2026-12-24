<?php

namespace Tests;

use Testo\Filter\Group;
use Testo\Test;

#[Group('db', 'slow')]
final class Grouped
{
    #[Test]
    #[Group('a b')]
    public function one(): void {}

    #[Test]
    #[Group(self::NAME)]
    public function computed(): void {}

    #[Test]
    #[Group('  ')]
    public function blank(): void {}

    #[Test]
    #[\Other\Group('db')]
    public function foreign(): void {}
}

#[Test]
#[\Testo\Filter\Group(NAME, 'fn')]
function grouped(): void {}
