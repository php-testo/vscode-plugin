<?php
namespace Cases;

use Testo\Test;
use Testo\Data\DataProvider;
use Testo\Data\DataSet;
use Testo\Data\DataZip;

final class Data
{
    #[Test]
    #[DataProvider('looped')]
    public function fromLoop(int $a): void {}

    #[Test]
    #[DataProvider('literal')]
    #[DataSet([5], 'five')]
    #[DataProvider([self::class, 'literal'])]
    #[DataProvider([Data::class, 'instance'])]
    #[DataZip(new DataProvider('literal'), new DataProvider('literal'))]
    public function mixed(int $a): void {}

    #[Test]
    #[DataProvider('Cases\provide')]
    public function fromFunction(int $a): void {}

    #[Test]
    #[DataProvider('mixedYields')]
    public function fromYieldFrom(int $a): void {}

    #[Test]
    #[DataProvider('spread')]
    public function fromSpread(int $a): void {}

    #[Test]
    #[DataProvider('instance')]
    public function fromInstance(int $a): void {}

    #[Test]
    #[DataSet([1])]
    public function oneSet(int $a): void {}

    #[Test]
    #[DataProvider('missing')]
    public function fromNothing(int $a): void {}

    public static function looped(): iterable
    {
        foreach ([1, 2] as $i) {
            yield [$i];
        }
    }

    public static function literal(): array
    {
        return [
            'one' => [1],
            [2],
        ];
    }

    public function instance(): array
    {
        return [[1]];
    }

    public static function spread(): array
    {
        return [...self::literal(), [3]];
    }

    public static function mixedYields(): iterable
    {
        yield [1];
        yield from [[2]];
    }
}

function provide(): iterable
{
    yield 'first' => [1];
    yield [2];
}
