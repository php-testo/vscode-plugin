<p align="center">
    <a href="docs/features.md"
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

Run, debug and measure your [Testo](https://php-testo.github.io) PHP tests without leaving the editor. Click the icon
next to a test and see the result right there: every status Testo knows, the output of each test, coverage in the
gutter and mutants in your code.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/php-testo/vscode-plugin/1.x/docs/images/tests-view-dark.png">
  <img alt="The Testo sidebar after a run: the toolbar, the status counters and the tree of tests, with the output below" src="docs/images/tests-view.png">
</picture>

- **Zero setup.** Open a project with `testo/testo` installed, and its tests are in the Testing view.
- **Every way to run.** From the gutter, the Testing view, the Explorer, a launch configuration or a task.
- **Debug, coverage and mutation testing** in one click, with Xdebug, PCOV, turbocov and Infection.
- **Docker-friendly.** PHP can run in a container, with paths mapped both ways.
- **The PhpStorm experience.** The extension follows the
  [Testo plugin for PhpStorm](https://plugins.jetbrains.com/plugin/28842-testo) as closely as VS Code allows.

## Get started

1. Install **Testo PHP** from the
   [Visual Studio Marketplace](https://marketplace.visualstudio.com/items?itemName=Testo.testo-vscode) or
   [Open VSX](https://open-vsx.org/extension/Testo/testo-vscode), or run:

   ```bash
   code --install-extension Testo.testo-vscode
   ```

2. Have Testo in your project: `composer require --dev testo/testo` (0.10.40 or later is recommended).
3. Open the project and trust the workspace. Your tests appear in the Testing view; press ▶ next to any of them.

## Run tests from the editor

Each test, class and data set gets a run icon in the gutter and a row in the Testing view. Run one data set, a method,
a file or everything; rerun the failed tests; stop a run at any time. A failure shows Testo's message, the diff of
expected and actual values and the line of the failed assertion, right in the editor.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/php-testo/vscode-plugin/1.x/docs/images/run-from-editor-dark.gif">
  <img alt="Running a test from the gutter" src="docs/images/run-from-editor.gif">
</picture>

The tree follows your edits as you type and knows Testo's rules: `#[Test]`, test classes, `#[TestInline]`,
`#[Bench]`, naming conventions, inherited tests and data providers. Code lenses run a `#[Group]`, a suite of the
config file or everything, and show which tests cover a method and which past runs hold a test.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/php-testo/vscode-plugin/1.x/docs/images/codelens-dark.png">
  <img alt="Code lenses above a group and a suite" src="docs/images/codelens.png">
</picture>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/php-testo/vscode-plugin/1.x/docs/images/test-explorer-dark.png">
  <img alt="The Testing view with a failed test and its diff in the editor" src="docs/images/test-explorer.png">
</picture>

## See the whole run in the Testo sidebar

The Tests view shows the latest run as PhpStorm does: Testo's statuses (passed, failed, error, risky, flaky, skipped
and more), a counter per status that filters the tree, and the duration of each test. The **Testo Channels** panel at
the bottom shows the output of whatever you select, the whole run at first. Both come up as a run starts, and the
keyboard focus stays in your editor. **Run All Tests** and **Rerun** in the toolbar also debug, cover or mutate
from their arrow, and a right-click on a test reruns it with **Debug**, **Run with Coverage**, **Run with Mutation**
or **Run with Configuration…**.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/php-testo/vscode-plugin/1.x/docs/images/rerun-with-mode-dark.gif">
  <img alt="Rerunning a test with coverage from the Tests view" src="docs/images/rerun-with-mode.gif">
</picture>

The History view keeps your past runs: replay one, repeat it, lock it or export it to share.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/php-testo/vscode-plugin/1.x/docs/images/history-view-dark.png">
  <img alt="The History view" src="docs/images/history-view.png">
</picture>

## Debug and coverage

**Debug** runs the same tests under Xdebug and stops at your breakpoints in VS Code's debugger; no `launch.json`
needed. **Coverage** fills the Test Coverage view and marks covered lines in the gutter, with Xdebug, PCOV or
turbocov; with Xdebug or turbocov, branches too.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/php-testo/vscode-plugin/1.x/docs/images/coverage-dark.png">
  <img alt="Coverage of a run in the editor and the Test Coverage view" src="docs/images/coverage.png">
</picture>

## Mutation testing

Run the tests with Infection and see which changes to your code they miss. The Mutations view groups the mutants by
file, mutator or status and shows the MSI; select one to see its diff in the Mutant Diff view, unified or side by side.
Escaped code is underlined in the editor, and from a mutant you can rerun it, run the tests that cover it, apply it or
ignore it.

Not set up yet? The Mutations view checks what mutation testing needs and offers a fix for what is missing: it installs
Infection with the Testo adapter, creates `infection.json5` and runs the tests with Mutation. The **Infection Options**
section of the Mutations sidebar edits what to mutate, the Git base, the threads and the Infection flags in place.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/php-testo/vscode-plugin/1.x/docs/images/mutation-run-dark.gif">
  <img alt="A mutation run filling the Mutations view" src="docs/images/mutation-run.gif">
</picture>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/php-testo/vscode-plugin/1.x/docs/images/mutations-dark.png">
  <img alt="The Mutations view with an escaped mutant's diff" src="docs/images/mutations.png">
</picture>

## Configure without JSON

The Settings section of the Testo sidebar edits the main options in place: the PHP interpreter, the configuration file,
the coverage engine and level, the code lenses and the test filters of the folder or of a preset. Its **Preset**
dropdown picks the run preset of a folder: the Testo run configurations PhpStorm keeps in `.run.xml` files run here too,
and you can edit, save and create them without leaving VS Code. **Testo: Edit Run Configurations** opens a form with
every option of a run configuration.

<p>
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/php-testo/vscode-plugin/1.x/docs/images/settings-view-dark.png">
    <img alt="The Settings section of the Testo sidebar" src="docs/images/settings-view.png" width="49%">
  </picture>
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/php-testo/vscode-plugin/1.x/docs/images/run-configurations-dark.png">
    <img alt="The run configuration form" src="docs/images/run-configurations.png" width="49%">
  </picture>
</p>

The settings you are most likely to touch:

| Setting | What it is for |
|---|---|
| `testo.php` | The PHP interpreter, when the detected one is not the one you want. |
| `testo.config` | A Testo configuration file other than `testo.php`. |
| `testo.commandPrefix`, `testo.pathMappings` | PHP in Docker: the command that reaches the container and where the project is mounted. |
| `testo.coverage.engine` | `xdebug`, `pcov`, `turbocov` or `none`. |

Every setting is in [docs/settings.md](docs/settings.md).

## More

- [Every feature in detail](docs/features.md): discovery rules, run with arguments, tasks and launch configurations,
  writing tests, mutation testing, requirements of Debug, Coverage and mutation testing.
- [Testo documentation](https://php-testo.github.io).
- [Contributing](CONTRIBUTING.md): building, testing and releasing the extension.

## Licence

BSD 3-Clause, as the Testo plugin for PhpStorm. See [LICENSE](LICENSE).
