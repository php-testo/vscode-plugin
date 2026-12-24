# Changelog

## Unreleased

### Features

* in the class body of a Testo test class, complete `test`, `data` and `bench` into a test method, a data provider
  and a bench method, adding the `use` their attribute needs
* **Generate Testo Test Method**: a source action that adds a `#[Test]` method after the member at the cursor, as
  PhpStorm's Generate does

## 0.1.0

The first preview (alpha) release, published by `Testo` as `Testo.testo-vscode` on the Visual Studio Marketplace and
Open VSX.

### Features

* start in Testo projects only (a `testo.php`, `testo/testo` in Composer, or Testo installed in `vendor`); in another
  PHP project show no Testo view or menu entry, and start once Testo appears there
* discover Testo tests by Testo's rules: test classes, methods and functions, benchmarks, inline tests, data providers
  and their data sets
* read suite locations and plugins from the Testo configuration file
* run all tests, a file, a class, a method, a function or one data set from the Test Explorer, the editor gutter or the
  Explorer context menu
* run or debug the tests of the open file from the run button of the editor title
* show each result on its test item: status, failure message (with a diff when Testo sends expected and actual
  values), the failed assertion's line and the stack trace
* show the latest run in a Testo view in the bottom panel: a tree of the run with its counters and verdict
* leave tests hidden in the Test Explorer out of a run
* debug any test item with Xdebug through PHP Debug: a Debug profile with its own listening session
  (`testo.debug.port`)
* run any test item with coverage: a Coverage profile that fills VS Code's coverage view and gutter from Testo's
  Cobertura report (`testo.coverage.*`)
* read Clover and coverage-xml reports too, and the coverage reports `testo.php` announces; filter a file's coverage
  by the test that covers it, and show a «N covering tests» lens above methods and functions
* follow edits across files: rebuild the files that inherit from, use or take data from a changed one, and follow
  folders created, deleted or renamed; warn once about a class declared in two files
* run a group, a suite or the config file from a CodeLens
* write, open and announce the reports of every run, with report buttons in the Testo view
* keep a folder per run with its output, tests and `run.json` manifest, cleaned up by `testo.history.keep`
* list the archived runs in a Testo History view: replay one into the Testo view, repeat it, keep, lock or drop it,
  and clear the history
* export a run as a zip and import one back, and reveal a run's folder
* show a «Show history» lens above each test an archived run holds
* open the file `testo` as PHP, and warn on `#[Group]` names the command line cannot select
* run Testo in a container through `testo.commandPrefix` (for example `docker compose exec`) with
  `testo.pathMappings`: results, failures and stack frames map back to the host files, and Cancel stops PHP in the
  container
* with `testo.php` empty, run the PHP of DEVSENSE PHP Tools, else of `php.executablePath`,
  `php.validate.executablePath` or `php.debug.executablePath`, else `php` on the `PATH`; the Testo output channel names it
* start Testo from Run and Debug: launch configurations of type `testo` with `kind` and `paths`
* package the extension as a VSIX (`npm run vsix`)

### Continuous integration

* check the extension on Ubuntu and Windows and build the VSIX on every push to `main` and every pull request
* publish a tagged version `v*` to Open VSX and attach the VSIX to a GitHub release, for the upload to the Visual
  Studio Marketplace
