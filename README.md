# Testo for VS Code

Run [Testo](https://php-testo.github.io) PHP tests from the VS Code Test Explorer.

The extension follows the [Testo plugin for PhpStorm](https://plugins.jetbrains.com/plugin/28842-testo) as closely as
VS Code allows.

## Features

- **Discovery.** The Testing view lists the Testo tests of the workspace by file: test classes with their methods, and
  test functions. The rules are the PhpStorm plugin's:
  - methods and functions with `#[Test]` or `#[TestInline]`;
  - methods with `#[Bench]`;
  - public `test*` methods;
  - public instance methods of a class marked `#[Test]`;
  - classes named `*Test` or `*TestBase`, and `#[TestRectorFixtures]` cases.

  Attribute names are resolved through `use` imports. The list follows edits as you type.
- **Run.** Run everything, a file, a class, a method or a function from the Testing view, from the run icons in the
  editor gutter, or from the Explorer context menu (**Run Testo Tests** on a file or folder).
- **Rerun failed tests.** VS Code passes the failed tests back to Testo, one `--filter` each.
- **Results.**
  - Each test shows passed, failed, errored or skipped. The table below maps the Testo statuses.
  - A failure shows Testo's message, a diff when Testo sends expected and actual values, the line of the failed
    assertion, and the stack trace.
  - Data sets appear under their test as they run.
  - Test output goes to the test's output.
- **Cancel.** Stopping a run stops Testo.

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

## Settings

| Setting | Default | Meaning |
|---|---|---|
| `testo.php` | `php` | The PHP interpreter. On Windows, give the path of `php.exe` when `php` on the `PATH` is a `.bat` file. |
| `testo.executable` | `vendor/bin/testo` | The Testo script, relative to the workspace folder or absolute. It always runs through PHP. |
| `testo.config` | empty | The configuration file, passed as `--config`. Empty: Testo reads `testo.php` from the working directory. |
| `testo.cwd` | empty | The directory Testo runs in. Empty: the directory of `testo.config` when it is named `testo.php`, else the nearest folder above the Testo script that holds `testo.php` or `composer.json`, else the workspace folder. |
| `testo.runnerOptions` | `["-q", "-n", "--teamcity"]` | Options after `run`. `--teamcity` is always added. |
| `testo.include` | `**/*.php` | Files searched for tests. |
| `testo.exclude` | `{**/vendor/**,**/node_modules/**,**/.git/**}` | Files never searched for tests. |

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

## Licence

BSD 3-Clause, as the Testo plugin for PhpStorm. See [LICENSE](LICENSE).
