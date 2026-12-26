<?php

namespace Acme\Tests;

use Testo\Application\Config\ApplicationConfig;
use Testo\Application\Config\SuiteConfig;

final class ConfigTest
{
    public function testBuildsAConfig(): void
    {
        $config = new ApplicationConfig(suites: [new SuiteConfig('Vendor', location: ['tests'])]);
    }
}
