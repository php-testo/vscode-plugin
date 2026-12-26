<?php

declare(strict_types=1);

namespace Fixture\Tests;

use Fixture\Grader;
use Testo\Assert;
use Testo\Test;

final class GraderTest
{
    #[Test]
    public function ninetyIsExcellent(): void
    {
        Assert::same((new Grader())->grade(90), 'excellent');
    }

    #[Test]
    public function eightyNineIsAPass(): void
    {
        Assert::same((new Grader())->grade(89), 'pass');
    }

    #[Test]
    public function fiftyIsAPass(): void
    {
        Assert::same((new Grader())->grade(50), 'pass');
    }

    #[Test]
    public function fortyNineFails(): void
    {
        Assert::same((new Grader())->grade(49), 'fail');
    }
}
