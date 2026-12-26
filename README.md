<p align="center">
    <a href="#features"
><img alt="TESTO"
         src="https://raw.githubusercontent.com/php-testo/vscode-plugin/1.x/resources/readme/logo-full.png"
         style="width: 2in; display: block"
    /></a>
</p>

<p align="center">Testo PHP testing framework support for Visual Studio Code</p>

<div align="center">

[![Documentation](https://img.shields.io/badge/Documentation-blue?style=for-the-badge&logo=gitbook&logoColor=white)](https://php-testo.github.io)
[![Support on Boosty](https://img.shields.io/static/v1?style=for-the-badge&label=&message=Sponsorship&logo=Boosty&logoColor=white&color=%23F15F2C)](https://boosty.to/roxblnfk)

[![VS Marketplace](https://vsmarketplacebadges.dev/version-short/Testo.testo-vscode.svg?label=VS%20Marketplace&style=flat-square)](https://marketplace.visualstudio.com/items?itemName=Testo.testo-vscode)
[![Open VSX](https://img.shields.io/open-vsx/v/Testo/testo-vscode?label=Open%20VSX&style=flat-square)](https://open-vsx.org/extension/Testo/testo-vscode)
[![GitHub release](https://img.shields.io/github/v/release/php-testo/vscode-plugin?label=GitHub&style=flat-square)](https://github.com/php-testo/vscode-plugin/releases/latest)
[![CI](https://github.com/php-testo/vscode-plugin/actions/workflows/ci.yml/badge.svg?branch=1.x)](https://github.com/php-testo/vscode-plugin/actions/workflows/ci.yml?query=branch%3A1.x)
[![License](https://img.shields.io/github/license/php-testo/vscode-plugin.svg?style=flat-square)](LICENSE)

</div>

<br />

# Testo for VS Code

Run [Testo](https://php-testo.github.io) PHP tests from the VS Code Test Explorer.

The extension follows the [Testo plugin for PhpStorm](https://plugins.jetbrains.com/plugin/28842-testo) as closely as
VS Code allows.

## Installation

Install **Testo PHP** (`Testo.testo-vscode`) from the
[Visual Studio Marketplace](https://marketplace.visualstudio.com/items?itemName=Testo.testo-vscode) or from
[Open VSX](https://open-vsx.org/extension/Testo/testo-vscode), or run:

```bash
code --install-extension Testo.testo-vscode
```

## Features

- **Discovery.** The Testing view lists the Testo tests of the workspace by file: test classes with their methods, and
  test functions. The rules are Testo's:
  - methods and functions with `#[Test]`;
  - public `void` or `never` methods of a class marked `#[Test]`, static ones included;
  - methods and functions with `#[TestInline]` or `#[Bench]`, whatever their visibility;
  - with `NamingConventionPlugin` in the suite: `test*` methods of `*Test` classes, and `test*` functions (prefix and
    suffix as configured);
  - `#[TestRectorFixtures]` classes, with `RectorTestingPlugin`.

  Only files under the suite locations of the Testo config file are searched. Under a test the view shows one child
  per kind when a test has more than one, its providers, and the data sets when the provider's body fixes them.
  Lifecycle hooks are left out. A test inherited from a parent class or a trait of the workspace is listed under the
  concrete class and opens where it is declared; an abstract class is listed with the tests it has in its concrete
  subclasses; running it runs those tests in the subclasses, and it takes the worst of their outcomes once each of
  them has one. Attribute names are resolved through `use` imports. The list follows edits to a file as you type,
  together with the files that inherit from it, use its traits or take data from its providers.
- **Discovery log.** When a test is missing from the Testing view, open **View › Output** and pick **Testo**. It
  shows, per workspace folder, the run directory, the config file read (or none), the suite locations, how many PHP
  files were scanned, the tests found in each file, or that it has none or lies outside every suite location, and
  every error: a config file that cannot be read statically, a file that cannot be read, a PHP parser that does not
  load. Edits as you type are logged at the Trace level.
- **Run.** Run everything, a file, a class, a method, a function or one data set from the Testing view, from the run icons
  in the editor gutter, or from the Explorer context menu (**Run Testo Tests** and **Run Testo Tests with Coverage** on
  a file or folder). In a file with Testo tests, the run button of the editor title offers **Run Testo Tests in File**,
  **Debug Testo Tests in File** and **Run Testo Tests in File with Coverage**.
- **Run with arguments.** **Testo: Run with Arguments…** asks for the arguments after `testo run` (the last ones are
  filled in), and runs one workspace folder with them in the Testing view; tests Testo does not report keep their
  state. A `--config` among them replaces `testo.config`. Repeating such a run from the history shows its arguments in
  the same box first. Tasks of type `testo` run Testo in a terminal: the extension lists **testo run** per folder, and
  a task in `tasks.json` takes `args` and an optional `folder` name; `--config` is added from `testo.config` unless
  `args` name one.
- **Rerun failed tests.** VS Code passes the failed tests back to Testo, one `--filter` each.
- **Hidden tests.** Tests hidden in the Testing view stay out of a run. Testo has no option to leave a test out, so
  such a run selects the listed tests that remain: a test the list does not show does not run then. Data sets of one
  method run in separate processes, since Testo keeps one data set selector per method.
- **Results.**
  - Each test shows passed, failed, errored or skipped. The table below maps the Testo statuses.
  - A failure shows Testo's message, a diff when Testo sends expected and actual values, the line of the failed
    assertion, and the stack trace.
  - Data sets appear under their test as they run, one item per test type; a result with no item gets one under its
    parent.
  - Test output goes to the test's output.
- **Cancel.** Stopping a run stops Testo.
- **Testo sidebar and panel.** The Tests view of the Testo sidebar shows the latest run as IDEA does: a toolbar row (Run
  All Tests, Rerun, Rerun Failed Tests, Stop, Refresh Tests, Show Test Explorer), the summary row with a counter per
  status that filters the tree, and the run's tree with Testo's status icons and durations. Run All Tests is a split
  button: its arrow, or a right-click, offers **Debug All Tests**, **Run All Tests with Coverage**, **Run All Tests with
  Mutation** and **Run All Tests with Configuration…**. **Rerun** repeats the run shown once it is complete, in its own
  mode, and its arrow reruns it as a plain run, **with Debugger**, **with Coverage** or **with Mutation**; a run started
  from a CodeLens or with Run with Arguments reruns as a plain run only. Its title has Expand All, Collapse All,
  **Repeat Run** and a **Rerun** submenu (Rerun, with Debugger, with Coverage, with Mutation) for a complete run, and
  the run actions below. A right-click on a test, a data set, a class or a file
  reruns it with **Run**, **Debug**, **Run with Coverage**, **Run with Mutation** or **Run with Configuration…** (a
  named profile), or offers **Jump to Source** and **Show Output**; the root, folder groups and suites without a
  location offer **Show Output** only. The Testo panel at the bottom shows the output of the node selected in the tree,
  or of the whole run, and opens when the first test of a run starts.
- **History.** The History view in the Testo sidebar lists the archived runs, newest first. **Replay** shows a run in
  the Tests view again, **Repeat Run** (its icon) starts it anew, the **Rerun** submenu of its menu starts it as a plain
  run, with the debugger, with coverage or with mutation (a run started from a CodeLens or with Run with Arguments: as
  a plain run only), **Keep**, **Do Not Keep** and **Lock** set how long it stays
  (`testo.history.keep` runs are kept, besides locked ones), and **Export Run…**, **Import Run…** and **Clear
  History** move runs in and out.
- **Debug.** The Debug profile runs the same tests under Xdebug: a breakpoint in a test or in the code under test stops
  the run in VS Code's debugger, and the results still arrive in the Testing view. The extension starts its own PHP
  Debug session, listening on `127.0.0.1` at `testo.debug.port`, and stops it when the run ends. Stop in the debug
  toolbar ends the run and marks the interrupted test errored. PHP Debug's defaults apply: `launch.json` is not read.
  Before the session starts, the run checks that PHP Debug is enabled and that `testo.php` loads Xdebug
  (`php --ri xdebug`), and it names the port when the session cannot listen. One debug run goes at a time.
- **Coverage.** The Coverage profile runs the same tests with coverage and fills VS Code's Test Coverage view and the
  editor gutter: covered lines, and branches with Xdebug (Testo 0.10.41 or later). Testo writes the reports of
  `testo.coverage.formats` into the run's own folder; the extension reads them (Cobertura, Clover, coverage-xml), and
  the coverage reports `testo.php` writes itself, when the last process ends. With coverage-xml, the coverage view
  filters a file by the test that covers it. Files under the working directory's `vendor/` and outside the workspace
  folder are left out. Before the run, `php -m` checks that the engine of `testo.coverage.engine` is loaded; with
  turbocov, it also warns when Xdebug is loaded next to it, since turbocov then collects nothing. A run that writes no
  report, or, with Xdebug, a report with no executed line, says why.
- **Run and Debug.** Launch configurations of type `testo` start a test run from the Run and Debug view: F5 debugs,
  **Run Without Debugging** runs. `kind` (`run`, `debug`, `coverage`) picks the profile, `profile` names a
  `testo.profiles` entry, `paths` lists files and folders (`${file}` is the open file; `${file}:${lineNumber}` is the
  test at the cursor, or its class between tests; a line on a folder is refused); without `paths`, every test of the folder runs. Without a
  launch.json, the view offers all tests, the current file, the current test and each named profile.
- **Writing tests.** In the class body of a Testo test class, completion offers `test`, `data` and `bench`: a
  `#[Test]` method, a data provider and a `#[Bench]` method, with tab stops. The `use` of the attribute is added
  after the other imports, or after the namespace or the `declare` statements; when its short name is taken by another
  class, the fully qualified name is written instead. **Source Action… › Generate Testo Test Method** adds an empty
  `#[Test]` method after the member at the cursor, or after the last member. Inside a string of `#[Group(…)]`,
  completion offers the group names the folder's tests use, less those the attribute already holds.
  **Testo: New Test…** in a folder's context menu creates `<Name>Test.php` with the namespace composer.json's PSR-4
  map gives that folder. **Testo: New Test for Class** (editor or Explorer) creates the test of a class that is not a
  Testo test, with an empty `#[Test]` method per chosen public method, in the first `autoload-dev` folder by default.
  In the Explorer, Testo test files in a suite location of a folder with Testo installed or a Testo config file carry a
  «T» badge (`testo.decorations.testFiles`).
- **Lens settings.** Each Testo lens can be hidden for a folder: `testo.codeLens.run` («Run group …», «Run suite …»
  and «Run all»), `testo.codeLens.history` («Show history») and `testo.codeLens.coveringTests` («N covering tests»).
  Open editors follow a change at once.
- **Mutations.** The Mutations view in the activity bar shows a mutation run of Infection kept with a Testo run:
  its mutants grouped by file, mutator or status, the MSI and covered MSI, each file's own MSI, and the files changed
  since the run. **Show Only Escaped** and **Filter by Mutator** narrow the list; selecting a mutant opens the diff of
  its code (the whole file while it is unchanged), **Show Output** what its tests printed, **Edit Source** its line.
  The **Mutant Diff** view under it shows what the selected mutant changes, numbered from its first line, **Unified**
  or **Side by Side** (kept across restarts), with **Apply Mutation** or **Revert Mutation** and **Open Diff in Editor**
  in its title.
  **Select Mutation Run…** lists the kept runs, pinned ones first, and so does the **Mutation Runs** view
  under it, where a click shows a run and the shown one is marked, and a right-click pins it, opens its report, reruns
  mutation testing of its process or selects its Testo run in the History view; **Mutation Options…** opens the run
  configuration form at the Mutation section of the shown run's folder. The **Infection Options** section above them,
  collapsed at first, edits what the next mutation run of a workspace folder uses, one row each: **Mutate** (the files
  the run covers, the lines changed in git, or everything infection.json5 names), **Git base**, **Threads**, and under
  «Flags» `--only-covering-test-cases`, `--with-uncovered` and `--with-timeouts`. A change is written to the folder's
  `testo.infection.*` settings when the field is left or Enter is pressed; with several folders, a picker chooses the
  folder; **Edit Infection Options…** opens the run configuration form at that folder's defaults. While a run preset
  other than «Default» is active, the section shows the preset's options read-only and **Edit Infection Options…**
  opens its `.run.xml` file. A Threads value the run cannot use is marked on its row. The **Mutation**
  profile in the Test Explorer's
  coverage menu runs the tests with coverage, one Testo process per workspace folder, with coverage-xml and JUnit
  always written, then starts Infection over each process whose tests all passed. On a complete Coverage or Mutation
  run, in the Tests view or the History view, **Mutate** starts Infection over that run, **Mutation Runs…** picks among its mutation
  runs, and **Open Mutation Report** opens the HTML report of the newest one, once one exists, in a tab or the
  browser as `testo.reports.openIn` says; **Copy Path** in the tab's title copies its path. In the editor and Explorer
  menus, **Mutate This File** and **Mutate This Folder** start Infection over the newest coverage or mutation run of the
  workspace folder whose tests passed with coverage-xml and JUnit written, narrowed to the file or folder clicked: with
  several items selected in the Explorer, only the clicked one is mutated, as in PhpStorm. They show only where that
  run covered code, and are disabled while a mutation run of it goes. Infection is looked for next to Testo, in
  `vendor/bin`, `tools/infection` or as a `.phar`.
  While no mutation run is shown, the Mutations view lists **Mutation testing setup** for the folder of the active
  editor: the coverage driver, Infection, the `testo/bridge-infection` adapter registered with Infection, an Infection
  config and a run ready to mutate, each passed or failed. A failed check offers its fix: **Open Settings** and **How to
  install** for the driver, **Install Infection** (after a confirmation, runs in a terminal `composer config --no-plugins
  allow-plugins.infection/extension-installer true`, which lets that Composer plugin register the adapter, then
  `composer require --dev infection/infection testo/bridge-infection`), **Create infection.json5** (sources from the `autoload` PSR-4 folders of `composer.json`) and
  **Run All Tests with Mutation**. While the list is in sight, it checks again when a fix ends, those files change or a
  run ends. **Check Setup** in the view title, or **Testo: Check Mutation Testing Setup**, leaves the shown run and
  checks again. A mutation start that finds Infection missing or the run not ready to mutate, or Infection exiting
  before its first mutant, says so with **Check Setup** (and **Show Output** for Infection's own output).
  On a mutant row, **Rerun Mutants** runs the chosen mutants again (a whole file in one process, except under the `git-lines` scope), **Tests** lists the
  tests that killed or covered it, each opening its declaration, and **Run Covering Tests (N)** runs them with
  coverage. **Apply Mutation** writes a mutant into its file and **Revert Mutation** takes it out again; **Ignore This
  Statement** puts `// @infection-ignore-all` above its statement; **Copy Mutation ID** copies the chosen mutants'
  IDs. In the view's title, **Rerun Escaped Mutants** reruns the escaped ones and **Rerun Mutation Testing** mutates
  the run's process again with the settings of now.
  In the editor, each line a mutant of the shown run (else the newest kept one) starts on gets a gutter icon of its
  worst status, and escaped code a wavy underline, while the file is unchanged since the run. Hovering a marked line,
  or its Code Actions, lists its mutants, each revealing its row, with **Rerun These Mutants (N)** and, for a single
  mutant, Apply and Ignore. **Show/Hide Mutants in Editor** in the view's title switches the marks, and **Mutant
  Statuses in Editor…** picks the statuses they show.
- **Run configurations.** **Testo: Edit Run Configurations**, or the gear of a Testo profile in the Test Explorer,
  opens a form over `testo.profiles` and each folder's defaults: Test runner, Command line, Filter, Reports, Coverage and Mutation,
  with the flag or variable each field produces. An unset field shows the folder's value greyed. Save writes each list
  back to the settings it came from; Run saves and runs the shown configuration. A run of a named configuration keeps
  its name: repeating it, mutating it and its **Mutation Options…** use that configuration while it exists.
- **Run presets.** Each Testo run configuration PhpStorm stores as a project file (`*.run.xml` of a workspace folder,
  outside `vendor` and `node_modules`) shows under its name in the Test Explorer run menus of Run, Debug, Coverage and
  Mutation, and in **Run with Configuration…** of the Tests view. It runs the folder's tests with the preset's values:
  a value the file leaves out takes PhpStorm's default, not the folder's. The PHP interpreter a preset names runs
  through the path `testo.phpInterpreters` gives that name; without one the run does not start. A file that is not
  well-formed XML is left out with a warning.
- **Settings.** The Settings section of the Testo sidebar, collapsed at first, edits the main options of a workspace
  folder in one row each: the PHP interpreter (the detected one, the paths already typed, or **Browse…**), the
  configuration file, the coverage engine and level; under «Editor», the three lens switches and the test file badge.
  Under «Filter», Types, Suites, Groups and Exclude groups hold the filter of the shown preset, one entry each; on
  «Default» they hold the folder's `testo.filter.*`, which applies only when the whole folder runs and no preset is
  active. On «Default» a change is written when the field is left or Enter is pressed; an empty field falls back to the
  default.
  With several folders, a picker chooses the folder. The other options are in **All options…**, which opens the run
  configuration form at that folder's defaults.
- **Preset dropdown.** Under the folder picker, **Preset** lists «Default» (the folder settings) and the folder's run
  presets. The chosen entry shows its values and becomes the folder's active preset, kept across restarts: Run All,
  Rerun, the Test Explorer, the gutter and the Tests view then run the folder's tests with it, its filter only on a run of
  the whole folder; Repeat Run keeps the preset of the run it repeats. While a preset is active, only its filter is
  sent, none of the folder's. While a preset is shown, **All options…** opens its `.run.xml` file.
  For a preset that names a PHP interpreter, the PHP field reads «name → path»; picking a PHP maps that name in
  `testo.phpInterpreters` and leaves the file as it is.
- **Saving presets.** An edit of a shown preset marks it «Edited» and waits for **Save**, which writes the file in
  PhpStorm's format: only the fields you changed, the rest as the file holds them now. **Save As…** writes the shown
  values, the folder's on «Default», to a new `.run/<name>.run.xml` and shows it. **Delete** moves the preset's file to
  the trash after a confirmation. Leaving an edited preset asks whether to save it; when its file changes on disk
  meanwhile, the edits stay and **Reload** shows the file.

| Testo status | Test Explorer |
|---|---|
| passed | passed |
| flaky, risky | passed, with the status written to the test's output |
| skipped, cancelled | skipped |
| failed | failed |
| error, aborted | errored |

## Requirements

- PHP and `testo/testo` installed with Composer in the project.
- Testo 0.10.40 or later is recommended. Testo 0.10.39 works, with the status read from the kind of message. An older
  Testo is detected and reported.
- A trusted workspace. Running tests executes the project's code.
- For the Debug profile: Xdebug 3 in the PHP of `testo.php`, and the
  [PHP Debug](https://marketplace.visualstudio.com/items?itemName=xdebug.php-debug) extension (checked with 1.40.2).
- For the Coverage profile: Xdebug, PCOV or turbocov in the PHP of `testo.php`, and Testo 0.10.17 or later (0.10.41
  for `testo.coverage.level`). turbocov needs `testo/codecov` 0.2.7 or later, on Linux or macOS.
- For mutation testing: what the Coverage profile needs, and Infection with the Testo bridge:
  `composer require --dev infection/infection testo/bridge-infection`.

## Settings

| Setting | Default | Meaning |
|---|---|---|
| `testo.php` | empty | The PHP interpreter. Empty: the PHP of DEVSENSE PHP Tools, else `php.executablePath`, `php.validate.executablePath` or `php.debug.executablePath`, else `php` on the `PATH` (under `testo.commandPrefix`, `php`); the Testo output channel names the one it runs. On Windows, give the path of `php.exe` when `php` on the `PATH` is a `.bat` file. |
| `testo.phpInterpreters` | `{}` | The PHP binary of each interpreter name the `.run.xml` presets use, e.g. `{ "PHP 8.4": "/usr/bin/php8.4" }`. |
| `testo.executable` | `vendor/bin/testo` | The Testo script, relative to the workspace folder or absolute. It always runs through PHP. |
| `testo.config` | empty | The configuration file, passed as `--config`. Empty: Testo reads `testo.php` from the working directory. |
| `testo.cwd` | empty | The directory Testo runs in. Empty: the directory of `testo.config` when it is named `testo.php`, else the nearest folder above the Testo script that holds `testo.php` or `composer.json`, else the workspace folder. |
| `testo.runnerOptions` | `["-q", "-n", "--teamcity"]` | Options after `run`. `--teamcity` is always added. |
| `testo.phpOptions` | `[]` | PHP's own options, before the extension's `-d` options and the Testo script, such as `-dmemory_limit=1G` or `-dextension=pcov`. The coverage and Xdebug checks run PHP with them too. |
| `testo.filter.types`, `testo.filter.suites`, `testo.filter.groups`, `testo.filter.excludeGroups` | `[]` | The folder's filter on «Default», one entry each: sent as `--type`, `--suite`, `--group` and `--group !name` only when the whole folder runs and no preset is active. A run of chosen tests, files, a lens or **Run with Arguments…** sends none. The Settings section and the folder defaults of the run configuration form edit them. |
| `testo.env` | `{}` | Environment variables for every Testo process, over the inherited ones. The variables the extension sets for coverage and debug runs still win. |
| `testo.include` | `**/*.php` | Files searched for tests. |
| `testo.exclude` | `{**/vendor/**,**/node_modules/**,**/.git/**}` | Files never searched for tests. |
| `testo.coverage.formats` | `["cobertura", "coverage-xml"]` | The reports a coverage run writes: `cobertura`, `clover`, `coverage-xml`. Empty: a bare `--coverage`. |
| `testo.coverage.level` | `auto` | `--coverage-level`: `line`, `branch`, `path`, or `auto`, which sends `branch` for Xdebug with Cobertura or Clover. |
| `testo.coverage.engine` | `xdebug` | The extension a coverage run enables: `xdebug` (`XDEBUG_MODE=coverage`), `pcov` (`-dpcov.enabled=1`), `turbocov` or `none`. Testo picks the driver itself. |
| `testo.coverage.turbocovPaths` | `[]` | For `turbocov`: the folders and files it collects, passed as `-dturbocov.collect_paths` joined with `:`; an empty list, or one of blank entries only, keeps the value from `php.ini`. Level `branch` or `path` also passes `-dturbocov.branches=1`. |
| `testo.coverage.options` | `["--type=!bench"]` | Options added to coverage runs only. `--type=!bench` is left out for a run of a benchmark. |
| `testo.debug.port` | `9003` | The port a debug run listens on for Xdebug, one for the whole workspace. Change it when a debug listener of your own uses 9003. |
| `testo.profiles` | `[]` | Named run configurations: `{ name, kinds, types, suites, groups, excludeGroups, settings }`. Each shows under its name in the Test Explorer run menus of its kinds (`run`, `debug`, `coverage`, `mutation`), adds `--type`, `--suite` and `--group` for its filter, and runs with its `settings` (the keys above without `testo.`) over the folder's. Read from user and workspace settings together; a workspace entry wins on a shared name. **Testo: Edit Run Configurations** edits them in a form. |

## Development

Requirements: Node.js 22 or later, and PHP with Composer for the extension tests.

```bash
npm install
npm run build          # bundle into dist/
npm run typecheck      # tsc --noEmit, strict
npm run lint           # eslint
npm test               # unit tests (vitest)
```

The extension tests start a real VS Code on `test/fixtures/workspace`, a small Testo project:

```bash
composer install --working-dir=test/fixtures/workspace
TESTO_PHP=/path/to/php npm run test:extension
```

`TESTO_PHP` is optional. Without it, the tests use `php` from the `PATH`.

To try the extension by hand, open this folder in VS Code and start **Run Extension** (F5) with a Testo project.

## Packaging

```bash
npm run vsix                                   # production bundle, then testo-vscode.vsix
code --install-extension testo-vscode.vsix     # install it into VS Code
```

The package holds the esbuild bundle, its two WASM files, the icons, this README, the changelog and the licences. It
carries no `node_modules`, since the bundle already contains every runtime dependency.

## Continuous integration

`.github/workflows/ci.yml` runs on every push to `1.x` and on every pull request:

1. `check`, on Ubuntu and Windows: `npm ci --ignore-scripts`, lint, typecheck, unit tests, `composer install` in the
   fixture project, and the extension tests (under `xvfb-run` on Linux).
2. `package`, on Ubuntu, after both checks pass: `npm run vsix`, uploaded as the `testo-vscode-<commit>` artifact.

The same run on your machine, in this order:

```bash
npm ci --ignore-scripts
npm run lint
npm run typecheck
npm test
composer install --working-dir=test/fixtures/workspace
npm run test:extension
npm run vsix
```

## Releasing

Releases go through [release-please](https://github.com/googleapis/release-please). `.github/workflows/release.yml`
runs on every push to `1.x`:

1. `release-please` keeps one release pull request open, «chore(1.x): release <version>». It takes the version
   from the conventional commits since the last release (`feat` a minor version, `fix` and the rest a patch, a
   breaking change a major one; 0.1.0 while there is no release yet) and writes it into `package.json`,
   `package-lock.json` and a new section of `CHANGELOG.md`: features, bug fixes, performance, reverts,
   dependencies and CI (`release-please-config.json`). Commits of other types are left out of the changelog.
   Do not edit `CHANGELOG.md` by hand or add an «Unreleased» section to it: the commit subjects are the changelog.
2. When that pull request is merged, the same workflow creates the GitHub release and its tag, the bare version without a
   `v` (`0.1.0`, `0.2.0`). Then `ci` checks and packages the tagged commit as CI does, and `publish` checks that
   `package.json` holds the released version, attaches that one VSIX to the GitHub release and sets the release notes
   to its `CHANGELOG.md` section. Then `open-vsx` and `marketplace` publish the same VSIX to Open VSX and to the Visual
   Studio Marketplace (publisher `Testo` in both).

Neither store reads tags: both take the version from `package.json` inside the VSIX. A rerun of a failed Release run
passes over a version a store already has.

The workflow holds no store token: both stores take the run's GitHub OIDC token through Trusted Publishing (`ovsx
publish --trusted-publishing`, `vsce publish --oidc`). Azure DevOps retires the global personal access tokens the
Marketplace took on 2027-01-27. Each store trusts this workflow once, set up by an owner of the publisher `Testo` with
the repository owner `php-testo`, the repository `vscode-plugin`, the workflow `release.yml` and no environment:

- Visual Studio Marketplace: <https://marketplace.visualstudio.com/manage/publishers/Testo>, Trusted Publishing, a new
  policy.
- Open VSX: <https://open-vsx.org/user-settings/trusted-publishers>, a trusted publisher for the extension
  `Testo.testo-vscode` (one per extension; the namespace owner registers it, and the extension must already have a
  version).

Renaming the workflow file needs both set up again.

To release:

1. Read the open release pull request: its version and changelog section. Edit the section only through new commits on
   `1.x`: release-please rewrites the pull request on every push.
2. Merge it. Only the person who owns the release merges it. Wait for the Release run to pass.
3. Check the extension's page in both stores after their checks finish (the Marketplace takes a few minutes; its
   publisher page is <https://marketplace.visualstudio.com/manage/publishers/Testo>).

The first release pull request starts from `bootstrap-sha` in `release-please-config.json`: its 0.1.0 section lists
the commits after it, above the text written by hand that `CHANGELOG.md` held before (release-please adds the title
and the heading). Later releases start from the previous release.

Rollback: a published version cannot be replaced in either store, so a bad release is undone by the next one. Land the
fix, or a `revert` of the bad commits, and merge the next release pull request; installed copies update to it.

## Licence

BSD 3-Clause, as the Testo plugin for PhpStorm. See [LICENSE](LICENSE).
