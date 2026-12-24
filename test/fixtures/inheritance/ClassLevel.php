<?php

declare(strict_types=1);

namespace Tests\Fixture;

use Testo\Test;

#[Test]
abstract class ClassLevelBase {}

abstract class ClassLevelMiddle extends ClassLevelBase {}

#[Test]
trait MarksTests {}

final class ClassLevelGrandchild extends ClassLevelMiddle
{
    public function runs(): void {}

    public function helper(): int
    {
        return 1;
    }
}

final class UsesMarkingTrait
{
    use MarksTests;

    public function alsoRuns(): void {}
}

trait UsesMarks
{
    use MarksTests;
}

trait UsesUsesMarks
{
    use UsesMarks;
}

final class TraitOfTrait
{
    use UsesMarks;

    public function runsToo(): void {}
}

final class TraitTwoLevelsDown
{
    use UsesUsesMarks;

    public function notATest(): void {}
}
