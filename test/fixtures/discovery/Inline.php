<?php
namespace Cases;

use Testo\Test;
use Testo\Bench;
use Testo\Inline\TestInline;

final class Inline
{
    #[TestInline([1], 1)]
    private function single(int $a): int { return $a; }

    #[TestInline([1], 1)]
    #[TestInline([2], 2)]
    protected static function twice(int $a): int { return $a; }

    #[Test]
    #[TestInline([1], 1)]
    #[Bench(callables: [])]
    #[Bench(callables: [])]
    public function everything(int $a = 1): int { return $a; }

    public function notATest(): void {}
}

#[Bench(callables: [])]
function benched(): void {}

#[TestInline([1], 1)]
#[TestInline([2], 2)]
function inlined(int $a): int { return $a; }
