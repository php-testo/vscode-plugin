<?php
namespace App;

#[\Testo\Test]
final class CaseTest
{
    public function itWorks(): void {}

    #[\Testo\Bench]
    public function benchIt(): void {}
}
