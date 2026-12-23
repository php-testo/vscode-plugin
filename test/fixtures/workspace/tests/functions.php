<?php

declare(strict_types=1);

namespace Fixture\Tests;

use Testo\Assert;
use Testo\Test;

#[Test]
function standaloneFunction(): void
{
    Assert::same(\strtoupper('testo'), 'TESTO');
}
