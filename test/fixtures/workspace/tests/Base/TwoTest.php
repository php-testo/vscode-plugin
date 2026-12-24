<?php

declare(strict_types=1);

namespace Fixture\Tests\Base;

final class TwoTest extends AbstractBaseTest
{
    protected function value(): int
    {
        return 2;
    }
}
