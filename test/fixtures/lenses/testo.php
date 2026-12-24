<?php

use Testo\Application\Config\ApplicationConfig;
use Testo\Application\Config\SuiteConfig;

return new ApplicationConfig(
    suites: [
        new SuiteConfig('Unit', location: ['tests/Unit']),
        new SuiteConfig(location: ['tests/Feature'], name: 'Feature'),
        new SuiteConfig(SUITE, location: ['tests/Other']),
    ],
);
