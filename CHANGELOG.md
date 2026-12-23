# Changelog

## Unreleased

### Features

* discover Testo tests by the rules of Testo and the PhpStorm plugin: test classes, methods and functions, benchmarks,
  inline tests, data providers and their data sets
* read suite locations and plugins from the Testo configuration file
* run all tests, a file, a class, a method, a function or one data set from the Test Explorer, the editor gutter or the
  Explorer context menu
* show each result on its test item: status, failure message with a diff, the failed assertion's line and the stack
  trace
* show the latest run in a Testo view in the bottom panel: a tree of the run with its counters and verdict
* leave tests hidden in the Test Explorer out of a run
* package the extension as a VSIX (`npm run vsix`)

### Continuous integration

* check the extension on Ubuntu and Windows and build the VSIX on every push to `main` and every pull request
