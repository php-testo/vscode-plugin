<?php

declare(strict_types=1);

namespace Fixture\Tests\Base;

final class OneTest extends AbstractBaseTest
{
    protected function value(): int
    {
        return 1;
    }
}
