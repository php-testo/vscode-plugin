<?php

use Testo\Application\Config\ApplicationConfig;
use Testo\Application\Config\SuiteConfig;

return new ApplicationConfig(
    suites: [new SuiteConfig('Unreached', location: ['tests'])],
);
