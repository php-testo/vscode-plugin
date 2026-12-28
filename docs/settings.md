# Testo for VS Code: settings

Every setting of the extension. The Settings section of the Testo sidebar edits the main ones in place, and
**Testo: Edit Run Configurations** edits them and `testo.profiles` in a form ([features](features.md)).

## Running Testo

| Setting | Default | Meaning |
|---|---|---|
| `testo.php` | empty | The PHP interpreter. Empty: the PHP of DEVSENSE PHP Tools, else `php.executablePath`, `php.validate.executablePath` or `php.debug.executablePath`, else `php` on the `PATH` (under `testo.commandPrefix`, `php`); the Testo output channel names the one it runs. On Windows, give the path of `php.exe` when `php` on the `PATH` is a `.bat` file. |
| `testo.phpInterpreters` | `{}` | The PHP binary of each interpreter name the `.run.xml` presets use, e.g. `{ "PHP 8.4": "/usr/bin/php8.4" }`. |
| `testo.executable` | `vendor/bin/testo` | The Testo script, relative to the workspace folder or absolute. It always runs through PHP. |
| `testo.config` | empty | The configuration file, passed as `--config`, relative to the workspace folder or absolute. Empty: Testo reads `testo.php` from the working directory. |
| `testo.cwd` | empty | The directory Testo runs in. Empty: the directory of `testo.config` when it is named `testo.php`, else the nearest folder above the Testo script that holds `testo.php` or `composer.json`, else the workspace folder. |
| `testo.runnerOptions` | `["-q", "-n", "--teamcity"]` | Options after `run`. `--teamcity` is always added. |
| `testo.phpOptions` | `[]` | PHP's own options, before the extension's `-d` options and the Testo script, such as `-dmemory_limit=1G` or `-dextension=pcov`. The coverage and Xdebug checks run PHP with them too. |
| `testo.filter.types`, `testo.filter.suites`, `testo.filter.groups`, `testo.filter.excludeGroups` | `[]` | The folder's filter on «Default», one entry each: sent as `--type`, `--suite`, `--group` and `--group !name` only when the whole folder runs and no preset is active. A run of chosen tests, files, a lens or **Run with Arguments…** sends none. The Settings section and the folder defaults of the run configuration form edit them. |
| `testo.env` | `{}` | Environment variables for every Testo process, over the inherited ones. The variables the extension sets for coverage and debug runs still win. |

## PHP in Docker or elsewhere

| Setting | Default | Meaning |
|---|---|---|
| `testo.commandPrefix` | `[]` | A command that runs PHP somewhere else, such as a Docker Compose service: `["docker", "compose", "exec", "-T", "-w", "${containerCwd}", "app"]`. `${containerCwd}` is the working directory as the container sees it, through `testo.pathMappings`. The prefix must pass its arguments on unchanged, as `docker compose exec` does; `ssh` does not, since it joins them into one shell line. The container needs `sh`. Debugging through a prefix is not supported yet. |
| `testo.pathMappings` | `[]` | Folders that PHP sees under another path, such as a mounted project: `[{"host": ".", "container": "/app"}]`. Paths in the command are mapped to the container, and paths in results are mapped back. |

## Discovery and the editor

| Setting | Default | Meaning |
|---|---|---|
| `testo.include` | `**/*.php` | Files searched for tests. |
| `testo.exclude` | `{**/vendor/**,**/node_modules/**,**/.git/**}` | Files never searched for tests. |
| `testo.codeLens.run` | `true` | Show the «Run group …», «Run suite …» and «Run all» lenses above `#[Group]` attributes and suite configs. |
| `testo.codeLens.history` | `true` | Show the «Show history» lens above each test that an archived run holds. |
| `testo.codeLens.coveringTests` | `true` | Show the «N covering tests» lens above code that the shown coverage run covered. |
| `testo.diagnostics.groupNames` | `true` | Warn on `#[Group]` names the command line cannot select: blank, padded, starting with `!`, holding a comma, or none at all. |
| `testo.decorations.testFiles` | `true` | Mark Testo test files in the Explorer with a «T» badge: files in a suite location of a folder that has the Testo executable or a Testo config file. |

## Coverage and debug

| Setting | Default | Meaning |
|---|---|---|
| `testo.coverage.formats` | `["cobertura", "coverage-xml"]` | The reports a coverage run writes: `cobertura`, `clover`, `coverage-xml`. Empty: a bare `--coverage`. |
| `testo.coverage.level` | `auto` | `--coverage-level`: `line`, `branch`, `path`, or `auto`, which sends `branch` for Xdebug or turbocov with Cobertura or Clover, else none. `branch` needs Xdebug or turbocov, `path` needs Xdebug. |
| `testo.coverage.engine` | `xdebug` | The extension a coverage run enables: `xdebug` (`XDEBUG_MODE=coverage`), `pcov` (`-dpcov.enabled=1`), `turbocov` or `none`. Testo picks the driver itself. |
| `testo.coverage.turbocovPaths` | `[]` | For `turbocov`: the folders and files it collects, passed as `-dturbocov.collect_paths` joined with `:`; an empty list, or one of blank entries only, keeps the value from `php.ini`. Level `branch` or `path` also passes `-dturbocov.branches=1`; turbocov collects lines and branches, never paths, so Testo collects branches at level `path`. |
| `testo.coverage.options` | `["--type=!bench"]` | Options added to coverage runs only. `--type=!bench` is left out for a run of a benchmark. |
| `testo.debug.port` | `9003` | The port a debug run listens on for Xdebug, one for the whole workspace. Change it when a debug listener of your own uses 9003. |

## Reports, history and the panel

| Setting | Default | Meaning |
|---|---|---|
| `testo.reports.html` | `true` | Write Testo's HTML report on every run (`--log-html`). Needs Testo 0.10.41 or later. |
| `testo.reports.junit` | `true` | Write Testo's JUnit report on every run (`--log-junit`). |
| `testo.reports.openIn` | `tab` | Where an HTML report opens: `tab` or `browser`. |
| `testo.reports.autoOpen` | `never` | Open the HTML report on its own when a run ends: `never`, `tab` or `browser`. |
| `testo.reports.notify` | `true` | Show a notification when a run wrote an HTML report that did not open on its own. |
| `testo.history.keep` | `10` | How many finished runs the history keeps, besides locked runs. |
| `testo.console.minLogLevel` | `info` | The lowest PSR-3 level the Testo Channels panel shows, `emergency` to `debug`. Messages with no level, stdout and stderr always show. |

## Mutation testing

| Setting | Default | Meaning |
|---|---|---|
| `testo.infection.scope` | `covered` | What mutation testing mutates: `covered`, the code the run's tests covered; `git-lines`, the lines changed since the Git base (`--git-diff-lines`); `all`, every source file Infection is configured for. |
| `testo.infection.gitDiffBase` | empty | Infection's `--git-diff-base` for the `git-lines` scope. Empty: Infection's default. |
| `testo.infection.threads` | empty | Infection's `--threads`: a number or `max`. Empty: Infection's default. |
| `testo.infection.onlyCoveringTestCases` | `false` | Run only the test cases that cover a mutant (`--only-covering-test-cases`). |
| `testo.infection.withUncovered` | `false` | Mutate uncovered code too (`--with-uncovered`). |
| `testo.infection.timeoutsAsEscaped` | `false` | Pass `--with-timeouts`, so Infection's own result counts timed-out mutants as escaped. The MSI of the Mutations view and of the end notice still counts them as killed, as the PhpStorm plugin does. |
| `testo.infection.mutators` | empty | Infection's `--mutators`, such as `@default,-MethodCallRemoval`. Empty: the configured ones. |
| `testo.infection.staticAnalysisTool` | empty | Infection's `--static-analysis-tool`, such as `phpstan`. Empty: the option is not passed. |
| `testo.infection.options` | `[]` | Infection options added last, one argument per item. |

## Run configurations

| Setting | Default | Meaning |
|---|---|---|
| `testo.profiles` | `[]` | Named run configurations: `{ name, kinds, types, suites, groups, excludeGroups, settings }`. Each shows under its name in the Test Explorer run menus of its kinds (`run`, `debug`, `coverage`, `mutation`), adds `--type`, `--suite` and `--group` for its filter, and runs with its `settings` (the keys above without `testo.`) over the folder's. Read from user and workspace settings together; a workspace entry wins on a shared name. **Testo: Edit Run Configurations** edits them in a form. |
