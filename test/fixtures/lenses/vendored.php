<?php

use Testo\Application\Config\ApplicationConfig;

return new ApplicationConfig(suites: require __DIR__ . '/vendor/acme/suites.php');
