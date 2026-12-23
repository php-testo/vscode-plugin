<?php
use Testo\Application\Config\ApplicationConfig;

return new ApplicationConfig(
    suites: (require 'modules/x/testo.php')->suites,
);
