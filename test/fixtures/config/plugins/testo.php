<?php
use Testo\Application\Config\ApplicationConfig;
use Testo\Application\Config\FinderConfig;
use Testo\Application\Config\SuiteConfig;
use Testo\Convention\NamingConventionPlugin;

return new ApplicationConfig(
    suites: [
        new SuiteConfig(
            name: 'Unit',
            location: ['tests/unit', 'tests/Single.php'],
            plugins: [new NamingConventionPlugin(caseSuffix: 'Case', allowPrivate: true)],
        ),
        new SuiteConfig('Feature', ['tests/feature']),
        new SuiteConfig(
            'Rector',
            new FinderConfig([__DIR__ . '/rector'], exclude: ['rector/Fixture']),
            [new \Testo\Bridge\Rector\Testing\RectorTestingPlugin()],
        ),
    ],
);
