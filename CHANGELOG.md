# Changelog

## Unreleased

### Features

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
* package the extension as a VSIX (`npm run vsix`)

### Continuous integration

* check the extension on Ubuntu and Windows and build the VSIX on every push to `main` and every pull request
