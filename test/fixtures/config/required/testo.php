<?php
use Testo\Application\Config\ApplicationConfig;

return new ApplicationConfig(
    suites: require __DIR__ . '/suites.php',
    plugins: [new \Testo\Convention\NamingConventionPlugin('Spec', 'it')],
);
