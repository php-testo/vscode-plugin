<?php
use Testo\Application\Config\ApplicationConfig;
use Testo\Application\Config\SuiteConfig;

return new ApplicationConfig(
    suites: [
        new SuiteConfig('Unit', ['tests/unit']),
        ...[new SuiteConfig(location: ['tests/feature'], name: 'Feature')],
        new SuiteConfig(name: 'Unit', location: ['tests/again']),
    ],
);
