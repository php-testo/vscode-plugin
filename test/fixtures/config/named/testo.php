<?php

declare(strict_types=1);

use Testo\Application\Config\ApplicationConfig;
use Testo\Application\Config\FinderConfig;
use Testo\Application\Config\SuiteConfig;

// The layout of a real project (#591): `include:` is a PHP keyword used as a named argument.
$projectRoot = __DIR__;

return new ApplicationConfig(
    src: ['src'],
    suites: [
        new SuiteConfig(
            name: 'SRC',
            location: new FinderConfig(
                include: ['src'],
            ),
        ),
        new SuiteConfig(
            name: 'Unit',
            location: new FinderConfig(
                include: ['tests/Unit'],
                exclude: ['tests/Unit/Stub'],
            ),
        ),
        new SuiteConfig(
            name: 'Acceptance',
            location: new FinderConfig(include: [__DIR__ . '/tests/Acceptance']),
        ),
        new SuiteConfig(
            name: 'Tight',
            location: new FinderConfig(include:['tests/Tight']),
        ),
        new SuiteConfig(
            name: 'Commented',
            location: new FinderConfig(include /* the folders */ : ['tests/Commented']),
        ),
    ],
);
