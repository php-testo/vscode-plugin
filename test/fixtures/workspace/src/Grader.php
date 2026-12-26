<?php

declare(strict_types=1);

namespace Fixture;

final class Grader
{
    public function grade(int $score): string
    {
        if ($score >= 90) {
            return 'excellent';
        }

        if ($score >= 50) {
            return 'pass';
        }

        return 'fail';
    }
}
