# S2.3 exit check

`tests/Base/AbstractBaseTest.php` (an abstract class with one `#[Test]` method) and two concrete subclasses,
`OneTest.php` (passes) and `TwoTest.php` (fails), were added to a copy of `test/fixtures/workspace`; Testo 0.10.63,
PHP 8.4.23. The project root is written as `/w`.

- `inherited-in-two-subclasses.txt`: `run --teamcity --path tests/Base/OneTest.php --path tests/Base/TwoTest.php
  --filter Fixture\Tests\Base\OneTest::inherited --filter Fixture\Tests\Base\TwoTest::inherited`

Testo reports the inherited test under each concrete class and its file (spec S2, assumption 2).
