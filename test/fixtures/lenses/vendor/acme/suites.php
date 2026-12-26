<?php

use Testo\Application\Config\ApplicationConfig;
use Testo\Application\Config\SuiteConfig;

$example = new ApplicationConfig();

return [
    new SuiteConfig('Acme', location: ['tests']),
];
