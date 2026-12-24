<?php

declare(strict_types=1);

namespace Tests\Fixture;

use Testo\Test;

// Spec S2, criterion 20, checked on PHP 8.4.23: a method is a test when its getPrototype() carries #[Test].

class ProtoTop
{
    public function t(): void {}
}

class ProtoMarked extends ProtoTop
{
    #[Test]
    public function t(): void {}
}

final class ProtoOverride extends ProtoMarked
{
    public function t(): void {}

    #[Test]
    public function own(): void {}
}

abstract class PrivateBase
{
    #[Test]
    private function hidden(): void {}
}

final class PrivateChild extends PrivateBase
{
    public function hidden(): void {}

    #[Test]
    public function own(): void {}
}

interface ProtoI
{
    #[Test]
    public function i(): void;
}

abstract class ProtoAbstract implements ProtoI {}

final class ProtoK extends ProtoAbstract
{
    public function i(): void {}
}

interface ProtoT
{
    #[Test]
    public function t(): void;
}

final class ProtoD extends ProtoTop implements ProtoT {}
