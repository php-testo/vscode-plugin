<?php
use Testo\Application\Config\ApplicationConfig;
use Testo\Application\Config\SuiteConfig;

$dynamic = 'Dynamic';

return new ApplicationConfig(
    suites: [
        new SuiteConfig('Unit'),
        new SuiteConfig($dynamic),
    ],
);
