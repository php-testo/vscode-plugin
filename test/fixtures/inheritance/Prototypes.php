<?php

declare(strict_types=1);

namespace Tests\Fixture;

use Testo\Lifecycle\BeforeTest;
use Testo\Test;

interface Checks
{
    #[Test]
    public function check(): void;
}

final class ImplementsChecks implements Checks
{
    public function check(): void {}
}

abstract class Overridden
{
    #[Test]
    public function overridden(): void {}

    #[BeforeTest]
    public function setUp(): void {}
}

#[Test]
final class Overrides extends Overridden
{
    public function overridden(): void {}

    public function setUp(): void {}

    public function works(): void {}
}
