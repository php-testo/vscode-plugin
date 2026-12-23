<?php
use Testo\Test;

final class Broken
{
    #[Test]
    public function fine(): void {}

    #[Test]
    public function broken(): void { $a = 1 +* 2; }

    #[Test]
    public function afterBroken(): void {}
}

#[Test]
function freeFine(): void {}
