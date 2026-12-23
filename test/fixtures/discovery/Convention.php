<?php
final class OrderCheck
{
    public function testPlaced(): void {}
    private function testHidden(): void {}
    public function testlower(): void {}
    public function test(): void {}
    public function helper(): void {}
}

final class Order
{
    public function testIgnored(): void {}
}

abstract class AbstractCheck
{
    public function testAbstract(): void {}
}

function checkFree(): void {}
function testFree(): void {}
