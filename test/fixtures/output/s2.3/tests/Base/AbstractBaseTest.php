<?php

declare(strict_types=1);

namespace Fixture\Tests\Base;

use Testo\Assert;
use Testo\Test;

abstract class AbstractBaseTest
{
    abstract protected function value(): int;

    #[Test]
    public function inherited(): void
    {
        Assert::same(1, $this->value());
    }
}
