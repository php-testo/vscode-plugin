<?php
use Testo\Application\Config\SuiteConfig;

return [
    new SuiteConfig('A', [__DIR__ . '/a']),
    new SuiteConfig(name: 'B', location: ['b']),
];
