<?php

declare(strict_types=1);

use Testo\Application\Config\ApplicationConfig;
use Testo\Application\Config\SuiteConfig;
use Testo\Bridge\Rector\Testing\RectorTestingPlugin;

return new ApplicationConfig(
    suites: [
        new SuiteConfig(name: 'Unit', location: ['tests']),
        new SuiteConfig(name: 'Sources', location: ['src']),
        new SuiteConfig(name: 'Rector', location: ['rector'], plugins: [new RectorTestingPlugin()]),
    ],
);
