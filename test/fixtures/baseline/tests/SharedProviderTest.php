<?php
namespace App;

use Testo\Data\DataProvider;

final class SharedProviderTest
{
    #[\Testo\Test]
    #[DataProvider('shared')]
    public function first(int $x): void {}

    #[\Testo\Test]
    #[DataProvider('shared')]
    public function second(int $x): void {}

    public static function shared(): iterable
    {
        yield [1];
    }
}
