<?php
use Testo\Application\Config\ApplicationConfig;
use Testo\Application\Config\SuiteConfig;
use Testo\Convention\NamingConventionPlugin;

return new ApplicationConfig(
    suites: [new SuiteConfig('X', [__DIR__ . '/tests'])],
    plugins: [new NamingConventionPlugin()],
);
