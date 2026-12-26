<?php

declare(strict_types=1);

namespace Fixture\Tests;

use Fixture\Greeter;
use Testo\Assert;
use Testo\Test;

final class GreeterTest
{
    #[Test]
    public function greetsByTrimmedName(): void
    {
        Assert::same((new Greeter())->greet('  Ada '), 'Hello, Ada!');
    }

    #[Test]
    public function greetsAStrangerWithoutAName(): void
    {
        Assert::same((new Greeter())->greet('   '), 'Hello, stranger!');
    }
}
