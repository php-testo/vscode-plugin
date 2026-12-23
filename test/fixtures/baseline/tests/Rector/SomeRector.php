<?php
namespace App\Rector;

#[\Testo\Bridge\Rector\Testing\TestRectorFixtures('SomeRector')]
final class SomeRector
{
    public function refactor(): void {}
}
