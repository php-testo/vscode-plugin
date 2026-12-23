# S2.2 exit check

`testo.php`, `src/InlineMath.php` and `rector/NoopRector.php` (with two `*.php.inc` fixtures, not kept) were added to a
copy of `test/fixtures/workspace` with `testo/bridge-rector` 0.3.8 installed, Testo 0.10.63, PHP 8.4. The project
root is written as `/w`.

- `one-inline-of-a-method.txt`: `--path src/InlineMath.php --type inline --filter Fixture\InlineMath::add:1:0`
- `rector-case.txt`: `--path rector/NoopRector.php --type rector-fixture --filter Fixture\Rector\NoopRector`
