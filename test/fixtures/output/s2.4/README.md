# S2.4 exit check

`tests/CalculatorTest.php` of `test/fixtures/workspace` has `#[Test, \Testo\Filter\Group('arithmetic')]` on `adds`
only; Testo 0.10.63, PHP 8.4.23. The project root is written as `/w`.

- `group-arithmetic.txt`: `run --teamcity --group arithmetic`, what the lens «Run group arithmetic» starts with no
  runner options and no config setting.

Testo runs only `adds`, the test of the group, with no path or filter (spec S2, criterion 29).
