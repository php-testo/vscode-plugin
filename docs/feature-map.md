# Feature map: Testo IDEA plugin → VS Code extension

| | |
|---|---|
| Version | 0.22 (#777: S24 approved, rows E15, E16, the «later» rows E17–E21 and the S24 line; 0.21: #776: S23 approved, the S23 line; 0.20: #774: S22 approved, rows R4, R11, the «later» row R12 and the S22 line; 0.19: #775: S21 approved, the S21 line and the «later» row F19; 0.18: #693: S19 0.3, criteria 5–8 (S19.2) approved by the person, the S19 line; 0.17: #694: S20 0.3, suite and type choices in the run configuration form too, row E4 and the S20 line; 0.16: #694, #695: S20 approved, row E4 and the S20 line; 0.15: #693: S19 approved for S19.1, row F2, the S19 line and a §6 entry; 0.14: #676: S18 approved, rows M5, M7 and the S18 line; 0.13: #675: S17 approved, rows M10, M12 and the S17 line; 0.12: #674: S16 approved, row V1 and the S16 line; 0.11: #639: S15 approved, row M10; 0.10: #627: S14 approved, rows F17, F18 and the S14 line; F16 moves to S14, the person's answer to S14 Q1; 0.9: #617: S13 approved: rows M13, M14, E14 and the S13 line; R10 gets the Rerun split; 0.8: #592: S12 approved, the Testo sidebar: rows R9, R10, F16 and the S12 line; Y3 moves to the Testo container under S12 Q5; 0.7: #527: F9 names the `ssh` prefix limit, S10 v0.4; 0.6: S10 and S11 decided in #499: a command prefix with path mappings and a staging folder, Debug refused under a prefix until F12; named profiles from `testo.profiles` and a form in an editor tab; new «later» rows F12–F15; 0.5: S7, S8 and S9 decided in #496: Mutation is a coverage-kind profile, E8 moves to S8 as `testo` only, new «later» rows Y7, Y8, E11–E13, M11, M12; 0.4: H3 defaults to the tab and V6 is later, #494; 0.3: line references corrected, F1 follows Testo's rules, #487) |
| Date | 2026-12-26 |
| Status | Accepted by the lead in substance; decisions Q1–Q7 recorded (§3). Research for #484 (parent #483) |
| Author | spec analyst (AI agent), team vscode-plugin |
| Approved by | — (a map, not a spec: each slice gets its own triage and, where needed, a spec with the person's approval) |

Sources, read only, at these commits:

- `P:` IDEA plugin `github.com/j-plugins/testo-plugin` @ `24f4fb0`. `K` = `P:src/main/kotlin/com/github/xepozz/testo/`, `PS` = `P:src/phpstorm/kotlin/com/github/xepozz/testo/phpstorm/`, `BL` = `P:src/test/testData/baseline/` (golden outputs of the plugin's tests: the best executable spec to port).
- `T:` Testo framework `github.com/php-testo/testo` @ `87e0b160`.
- `D:` Testo docs `github.com/php-testo/php-testo.github.io` @ `552ddbb` (user guide `docs/guide/ide-plugin.md`, mockups `.vitepress/theme/ide/`).
- `Z:` Zed extension `github.com/zed-extensions/php`.

Research helpers collected the file:line references, and a script checked in v0.3 that each file exists and is long enough.

- **Re-opened by hand:** the key ones (command line, TeamCity formatter, protocol gate, CLI commands).
- **Not re-opened:** a reference to a range inside a file. It can still be off: check the lines before relying on them. `P:docs/` is untracked in the IDEA repo, so it is not part of `24f4fb0`.

Legend for the VS Code column:

- **Native**: a VS Code API covers it (Testing API, CodeLens, decorations, diagnostics, snippets, tree views).
- **Webview**: needs a custom webview (panel view or editor tab).
- **Partial**: possible with a visible difference, named in the row.
- **Not possible**: no API; the reason is named.

Some Testing APIs named below are recent: test-message stack frames, per-test coverage (`FileCoverage.includesTests`, `loadDetailedCoverageForTest`). The S1 spec fixes the minimum `engines.vscode` after checking the API's release notes.

---

## 1. How the plugin talks to Testo (the contract)

### 1.1 Command line

Shape (`BL/command-run.txt:2`, `K/launch/TestoCommandLine.kt:14-78`):

```
<php> [-d ini flags] <testo script> run -q -n --teamcity [coverage flags] <selection> --log-html=<dir>/report.html --log-junit=<dir>/junit.xml [--config <file>] <scope>
```

- **Executable.** Always run the PHP script through `php`: `php vendor/bin/testo …`. Never call `testo.bat` (it only wraps `php testo`, `T:bridge/symfony-console/bin/testo.bat`). Default location: Composer package `testo/testo`, binary `bin/testo` (`PS/TestoComposerConfig.kt:42-43`), so `vendor/bin/testo`. Missing executable: fail with a clear message (`BL/command-run.txt:200-201`).
- **Subcommands.** Testo has only `run` (default) and `init` (`T:bridge/symfony-console/bin/testo:49-55`).
- **Working directory**, first match wins (`K/tests/run/TestoRunPaths.kt:30-69`):
  1. a user-set working directory;
  2. the directory of the config file, only if it is named `testo.php`;
  3. walking up from the executable's folder, the first folder with `testo.php` or `composer.json` (only when the executable is inside the workspace);
  4. the workspace folder.
- **Runner options.** Default `-q -n --teamcity`, user-editable (`PS/tests/run/TestoRunConfigurationSettings.kt:10`).
- **Selection**, in this order (`K/launch/TestoCommandLine.kt:14-38`):
  - `--type <t>` repeated; `!t` excludes;
  - `--suite <s>` repeated;
  - `--group <g>` repeated (OR);
  - `--group !<g>` to exclude (there is no `--exclude-group`);
  - `--filter <selector>` repeated.
  - `--parallel` is never sent.
- **Scope.**
  - `--path <path relative to cwd>`.
  - A directory equal to the cwd sends no `--path`.
  - A file outside the cwd is an error. A bare run would run everything (`K/launch/TestoCommandLine.kt:68-81`).
- **Config.** `--config <file>`; without it Testo reads `./testo.php` (`D:docs/guide/cli-reference.md:43`).
- **Reports.**
  - `--log-html=<file>` and `--log-junit=<file>`, both on by default.
  - They are written to an extension-managed folder (`K/tests/run/TestoReportFlags.kt:16-35`).
- **Environment.** The plugin adds no variables of its own to a plain run. The user's variables pass through.

### 1.2 Selectors (what each "run" target sends)

The tail of a `locationHint` after `php_qn://<file>::` is exactly a `--filter` selector (`T:core/Output/Teamcity/Teamcity/Formatter.php:552-582`). Recommended for VS Code: run a tree item the way the IDEA plugin reruns a result node (`K/launch/TestoRunContexts.kt:358-367`), that is `--path <file> [--suite <testSuite>] [--type <testType>] --filter <fqn selector>`. The node's `testSuite` and `testType` attributes replace the suite and type of the run, and `--path` stays. Without them, a test that belongs to several suites runs once per suite. A multi-selection sends one `--filter` each, as Rerun Failed does (`PS/tests/actions/TestoRerunFailedTestsAction.kt:32-58`).

| Target | Arguments | Source |
|---|---|---|
| workspace / `testo.php` | `--config <file>` | `K/launch/TestoRunContexts.kt:62-67,169-174` |
| `new SuiteConfig('Unit')` | `--config <file> --suite Unit` (only for a literal name) | `:68-75` |
| directory | `--path <dir>` | `BL/command-run.txt` "directory scope" |
| class | `--path <file>` (untyped: everything in the class) | `:143-156` |
| class-level `#[Test]` / `#[TestRectorFixtures]` | `--path <file> --type test` / `--type rector-fixture` | `:89-98` |
| method / free function | `--path <file> --filter <name>`, or by FQN `--filter \Ns\Class::method` / `\Ns\func` | `BL/producer.txt:55-63,1006-1014` |
| data provider #p of a method | `--filter method:<p> --type test` | `BL/producer.txt:217-230` |
| data set d of provider p | `--filter method:<p>:<d>`; `p` and `d` 0-based, `d` = N-th `yield`/`return`, depth-first | `BL/producer.txt:325-333`; `K/util/ExitStatementsVisitor.kt:8-23` |
| `#[TestInline]` #i | `--filter fn:<i> --type inline` | `BL/producer.txt:518-531` |
| `#[Bench]` #i | `--filter method:<i> --type bench` | `BL/producer.txt:464-477` |
| `#[Group('db','slow')]` | `--group db --group slow` (no path, no filter) | `:76-88` |
| method of an abstract case | pick an inheritor: `--filter \Ns\Sub::method` | `:374-384` |

Do not send `--data-provider`. The IDEA plugin sends it when a method name contains `#` (`K/launch/TestoCommandLine.kt:61-64`), but `run` has no such option (`T:bridge/symfony-console/src/Command/Run.php:85-201`).

### 1.3 Output: TeamCity service messages

- **Format.** One `##teamcity[name attr='value' …]` per line on stdout.
- **Unescaping.**
  - `|n` → newline, `|r` → carriage return, `|x` → U+0085, `|l` → U+2028, `|p` → U+2029.
  - Any other `|c` → `c`, which covers `|'`, `||`, `|[` and `|]` (`K/tests/console/TestoReportStore.kt:211-218`).
  - Testo escapes only `| ' \n \r [ ]` (`T:core/Output/Teamcity/Teamcity/Formatter.php:475-482`). The TeamCity form `|0xNNNN` is not emitted today, although the doc comment above `escape()` claims it is. Recommended: decode it anyway.
- **Other lines.** Anything that is not a service message is plain output.
- **ANSI.** Escapes can precede a message, so strip them before matching (`:36-48`).
- **The tree is id-based**, not order-based:
  - each node message carries `nodeId` and `parentNodeId`;
  - the root is `'0'` (`T:…/Formatter.php:32,498-512`; `K/tests/TestoConsoleProperties.kt:179`);
  - concurrent tests interleave, so never nest by arrival order (`P:CHANGELOG.md:296-297`).

Handled messages (`K/tests/console/TestoOutputToGeneralEventsConverter.kt`):

| Message | Attributes | Meaning |
|---|---|---|
| `testCount` | `count` | adds to the expected total (several per run, summed) |
| `testSuiteStarted` | `name`, `nodeId`, `parentNodeId`, `locationHint`, `metainfo`, `testSuite`, `testType` | group node: suite, case, method with data sets |
| `testSuiteFinished` | `nodeId`, `status` | rolled-up status of the group (not counted in the tally) |
| `testStarted` | same as suite started | a leaf test; `metainfo` = PHPDoc summary (tooltip) |
| `testStdOut` / `testStdErr` | `nodeId`, `out`, `channel`, `level`, `icon`, `color`, `time` | output; with `channel` it belongs to a channel (§1.5) |
| `testFailed` | `nodeId`, `message`, `details`, `type`, `expected`, `actual` | failure text, stack trace in `details`, diff when `type='comparisonFailure'` |
| `testIgnored` | `nodeId`, `message` | skipped or cancelled |
| `testFinished` | `nodeId`, `status`, `duration` (ms), `assertions` | end of a leaf |
| `testMetadata` | `testName`, `name`, `type`, `value` | metadata; `type` ∈ `number ms bytes percent text link image video artifact` (`P:docs/metadata.md:19-66`) |
| `testoReport` | `format`, `path`, `name`; `relativePath` optional (omitted when the report lies outside the cwd); `schemaVersion` optional, not sent today (`T:…/Formatter.php:418-427`) | a report is being written (§1.6) |
| `buildProblem` | `description`, `identity` | a problem of the run, not of a test (e.g. `testo.noTests`); show once per `identity` |

`locationHint` forms (`T:…/Formatter.php:556-563`):

```
php_qn://path/to/BarTest.php::\Ns\BarTest                 a case
php_qn://path/to/BarTest.php::\Ns\BarTest::itWorks        a test, or its data-provider batch node
php_qn://path/to/BarTest.php::\Ns\BarTest::itWorks:0:1    one data set
php_qn://path/to/functions.php::\Ns\itWorksToo            a free test function
file://path/to/functions.php                             a case of free functions
```

- **Navigation.** Strip the `:p:d` suffix and resolve the class, method or function in the file.
- **Stack traces** (`K/tests/TestoStackTraceParser.kt:33-55`):
  1. Trim the lines of `details` and drop the blank ones.
  2. Keep the lines up to and including the first one that contains `[internal function]`.
  3. The failed line is the `(N)` after the test's file in the next-to-last kept line.

### 1.4 Statuses

The wire value is the lower-cased case of `Testo\Core\Value\Status` (`T:core/Core/Value/Status.php:17-55`; `T:…/Formatter.php:547-550`).

| Testo status | Message Testo emits | Fails the run | VS Code `TestRun` call |
|---|---|---|---|
| `passed` | `testFinished` | no | `passed` |
| `flaky` | `testFinished` | no | `passed` (+ note in output; see the icon gap in §2.2) |
| `risky` | `testStdOut` + `testFinished` | no | `passed` (+ note) |
| `skipped` | `testIgnored` + `testFinished` | no | `skipped` |
| `cancelled` | `testIgnored` + `testFinished` | no | `skipped` |
| `failed` | `testFailed` + `testFinished` | yes | `failed` |
| `error` | `testFailed` + `testFinished` | yes | `errored` |
| `aborted` | `testFailed` + `testFinished` | yes | `errored` |

- **Without a `status` attribute** (Testo before 0.10.40), infer the outcome from the message kind: failed, ignored or passed (`K/tests/console/TestoTestStatus.kt:47-53`).
- **Run verdict** (`K/tests/console/TestoProgressAction.kt:194-204`):
  - `success` / `failure`;
  - `successCancelled` / `failureCancelled` when the run was stopped;
  - the exit code wins over the tally unless the run was cancelled.

### 1.5 Channels

- **`channel` attribute.** Written as `<name>[/<flags>]`, split at the first `/` (`K/tests/console/ChannelMessageFlags.kt:21-35`; `P:docs/channels/message-flags.md:13-71`).
- **Flags:**
  - `s` stream (glue raw);
  - `b` block;
  - `n` new block (the last of `s`/`b`/`n` wins);
  - `c` own card (overrides them);
  - `t` test-only, hidden in aggregate views.
  - Unknown letters are ignored.
  - By default, consecutive messages of one channel merge into one card.
- **`level`.** A PSR-3 level, `emergency`…`debug`.
  - The default filter shows `info` and above.
  - Output with no level, an unknown level, `stdout` and `stderr` is always shown (`K/tests/console/LogLevelFilter.kt:24-57`).
- **`echo` output** of a test arrives on channel `stdout/s` (`D:docs/guide/messages.md:71`).
- **Display hints.** `icon=` and `color=` are hints for the channel tab (`K/tests/console/ChannelIcons.kt:26-82`).

### 1.6 Reports

- **Announcement.** `##teamcity[testoReport format='…' path='…' relativePath='…' name='…']` (`T:…/Formatter.php:405-427`).
  - `format` ∈ `html junit clover cobertura coverage-xml`.
  - `coverage-xml` is announced as `<dir>/index.xml`.
- **When to read.** The message fires when writing starts. Read the file only after the process exits, and ignore a file whose mtime is before the run start (`K/tests/console/TestoReportStore.kt:81-98`).
- **Path resolution** (`:226-236`):
  1. the path mapped back from a container or remote host;
  2. the raw `path`;
  3. `relativePath` under the workspace.

### 1.7 Versions

- **Minimum.** Testo 0.10.39 (`P:README.md:34`).
- **No version comparison.** The gate is the protocol itself: the first node message without `nodeId` stops all service-message processing. A notification then says to update Testo, naming the version read from the banner `\bTesto\s+v?(\d[\w.+-]*)` (`K/tests/console/TestoProtocolGate.kt:17-53`).
- **Features by version** (`T:CHANGELOG.md`; all must degrade gracefully when missing):

  | Since | Features | Changelog line |
  |---|---|---|
  | 0.10.40 | `status`, `assertions`, `testSuite`/`testType`, `testCount` | `:448` |
  | 0.10.41 | `--coverage-level` | `:423` |
  | 0.10.43 | bench metrics | `:378` |
  | 0.10.45 | bare `--log-html` | `:346` |
  | 0.10.46 | `testStarted` emitted when the test body begins | `:328` |

### 1.8 No listing command

- **Not available.** Testo cannot list tests without running them: there is no dry run, `--list` or discovery command (`T:bridge/symfony-console/bin/testo:49-55`; `D:docs/guide/cli-reference.md:13-35`).
- **What the IDEA plugin does.** It finds tests statically from PHP source (PSI) and builds the result tree from the run's TeamCity output.
- **Consequence for VS Code.** The extension needs its own PHP parser for discovery, and it must add result nodes that static parsing cannot see, such as data sets from dynamic providers.

### 1.9 Coverage and debug flags

- **Coverage reports** (`K/launch/TestoCoverageArguments.kt:10-57`):
  - `--coverage-clover=<f>` (default off);
  - `--coverage-cobertura=<f>` (default on);
  - `--coverage-xml=<dir>` (default on);
  - no format selected → a bare `--coverage`.
- **Coverage level.** `--coverage-level=line|branch|path`. With `auto`, send `branch` only for Xdebug together with Cobertura or Clover, otherwise nothing (`:45-51`).
- **Coverage-only extra options.** Default `--type=!bench` (`K/launch/TestoRunSelection.kt:99`).
- **Coverage engines:**
  - Xdebug: `XDEBUG_MODE=coverage` (the OpenIDE build, `P:src/openide/…/coverage/TestoCoverageProgramRunner.kt:137-141`);
  - PCOV: `-dpcov.enabled=1`;
  - PHPDBG: exists in the enum (`K/launch/TestoRunSelection.kt:110`) but is not offered in the UI.
- **Debug.** The IDE's PHP debugger supplies the Xdebug flags. The PhpStorm baseline shows `-dxdebug.mode=debug -dxdebug.client_port=9003 -dxdebug.client_host=127.0.0.1` (`BL/command-coverage.txt:15-23`). The exact session variables (`XDEBUG_SESSION`, `XDEBUG_CONFIG`) were not found in the plugin code.

---

## 2. Feature map

Each row:

- **IDEA**: what the IDEA plugin does, with its code location.
- **VS Code**: the closest equivalent.
- **Parity notes**: what the user will see differently.

The **Slice** column points to the build order in §4.

### 2.1 Finding tests and running them from the editor

| # | IDEA feature (source) | VS Code | Parity notes | Slice |
|---|---|---|---|---|
| F1 | **What counts as a test** (`K/mixin.kt:17-132`; FQNs in `K/TestoClasses.kt:3-56`). Class rule: name ends `Test`/`TestBase`, or `#[Test]`/`#[TestInline]`/`#[TestRectorFixtures]` on the class, or a method is a test or bench, or an ancestor has `#[Test]`. Method rule: `#[Test]`/`#[TestInline]`, or public with a `test*` name, or a public non-static, non-abstract, non-`__*`, non-bench method of a marked class. Function rule: `#[Test]`/`#[TestInline]`. Bench: method with `#[Bench]`. Attribute FQNs are resolved through `use`. | **Native** tree (`TestController`, `TestItem` with `uri` and `range`), filled by tree-sitter-php in the extension (§3 Q1, decided). | **Testo's rules, not IDEA's** (decided in #487, S2 Q1): the tree lists what Testo runs. Testo takes class-level `#[Test]` methods only with `void`/`never` (static ones too), counts `test*` methods only with `NamingConventionPlugin` configured, has no `*TestBase` suffix, and skips lifecycle methods; details in `docs/specs/s2-discovery-selectors.md`. Cross-file rules (an ancestor's `#[Test]`, subclasses of an abstract case, providers in other classes) need a workspace index. | S1 (classes, methods, functions), S2 (rest) |
| F2 | **Gutter run icons** on class, method, function, `#[Test]`, each `#[DataProvider]`/`#[DataSet]`/`#[TestInline]`/`#[Bench]` attribute, `yield`/`return` of a provider, `#[Group]`, `new ApplicationConfig`, `new SuiteConfig` (`K/tests/TestoTestRunLineMarkerProvider.kt`; `K/launch/TestoRunContexts.kt`; `BL/gutter.txt`) | **Native** for every `TestItem` with a `range`: VS Code draws the run/debug icon and the status in the gutter. Data sets → child items whose range is the `yield` line. Attributes of one test → child items `method:i`. | **Partial**: the gutter icon shows only VS Code's passed/failed/skipped state, not the 8 Testo statuses. `#[Group]`, `ApplicationConfig` and `SuiteConfig` are not tests → CodeLens «Run group» / «Run suite» / «Run all», on every file that creates a config (S19). | S1, S2, S19 |
| F3 | **Choosers**: a test of an abstract case asks for the inheritor; a provider shared by several tests asks for the test (`PS/tests/run/TestoRunConfigurationProducer.kt:160-249`) | **Native**: `window.showQuickPick` before the run, or one child item per inheritor. | Inheritors as children avoid a popup. Recommended. | S2 |
| F4 | **Run from project tree**: directory, file, `testo.php` (`K/launch/TestoRunContexts.kt:169-174`) | **Native**: Explorer context menu command `Testo: Run`. Files and directories are also tree items. | Same. | S1 |
| F5 | **Run profiles**: Run / Debug / Coverage / Mutation executors (`P:src/main/resources/META-INF/plugin.xml`; `coverage.xml:9`) | **Native**: `TestRunProfile` kinds `Run`, `Debug` and `Coverage`. Mutation → a second `Coverage`-kind profile labelled «Mutation» (VS Code has no fourth kind), so its coverage run fills the coverage view (decided in #496, S9 Q1). | Mutation appears among the coverage profiles, not as its own button. | S1 run, S3 debug, S6 coverage, S9 mutation |
| F6 | **Debug** through the IDE's PHP debugger (`PS/tests/run/TestoDebugRunner.kt:61-67`) | **Partial**: start a «Listen for Xdebug» session of the PHP Debug extension (`xdebug.php-debug`) with `vscode.debug.startDebugging`, then spawn Testo with `XDEBUG_MODE=debug XDEBUG_SESSION=1` (or `-dxdebug.start_with_request=yes`). | Depends on a third-party extension; declare it as recommended, not required. Refused under `testo.commandPrefix` until F12 (S10 criterion 22). | S3 |
| F7 | **Run configuration** (`PS/tests/run/TestoTestRunConfigurationEditor.kt`):<br>• Filter: types, suites, groups, exclude groups, with a picker of the project's `#[Group]` names;<br>• Reports: HTML, JUnit;<br>• Coverage: engine, level, formats, extra options;<br>• Mutation: scope, git base, threads, flags, mutators, static analysis, extra;<br>• interpreter, options, working directory, environment;<br>• runner options. | **Native** for the values: workspace settings `testo.*` (`contributes.configuration`). **Webview** for an IDEA-like dialog: the profile's `configureHandler` opens it. | Named configurations: run profiles from `testo.profiles`, the user and the workspace list together, one VS Code profile per kind with the same label; folder settings `testo.env`, `testo.phpOptions`; the form «Testo Run Configurations» is an editor tab opened by each profile's gear and a command (S11, #499). «Store as project file» = `.vscode/settings.json` or the `.code-workspace` file. Parallel, a fixed scope and «Include system environment variables» are later (F13–F15). | S1 (php, executable, config, cwd), S11 (full form) |
| F8 | **Run Anything** `testo run …` (`K/tests/runAnything/TestoRunAnythingProvider.kt:10-26`) | **Native**: command `Testo: Run with arguments…` (input box), plus a `TaskProvider` for `testo` tasks. | Same idea. | S8 |
| F9 | **Remote interpreters**: Docker / Compose / WSL / SSH, path mappings (`PS/…/TestoReportTarget.kt:12-61`; `P:CHANGELOG.md:113-128`) | **Partial**. Under Remote-WSL, Remote-SSH and Dev Containers the extension runs on the remote host, so this works without extra code. For Docker Compose without Dev Containers: `testo.commandPrefix` (a string array with `${containerCwd}`) and `testo.pathMappings` (`[{host, container}]`) for the command, `locationHint`, stack frames, coverage, report and Infection paths; outputs the container cannot reach are staged in `<cwd>/.testo-staging` and copied back; Cancel stops PHP in the container through a pid wrapper (S10, #499). | No interpreter picker as in PhpStorm. IDEA stages only inputs and runs without an unreachable report; S10 stages outputs too. Debug through a prefix is later (F12). A prefix that joins its arguments into one string (`ssh host …`) runs no test and is later; Remote-SSH reaches an SSH host (S10 v0.4, Q7). | S10 |
| F10 | **Rerun styles**: trio vs split button (`K/tests/actions/TestoRerunStyle.kt:12-19`) | **Not possible / not needed**: VS Code has its own Rerun, Rerun Failed and Debug buttons. | Dropped. | — |
| F11 | **Rerun Failed** (`PS/tests/actions/TestoRerunFailedTestsAction.kt:32-58`) | **Native** («Rerun Failed Tests»): the extension receives the failed items and sends one `--filter` each. | Same. | S1 |
| F12 | **Debug with a remote interpreter**: PhpStorm debugs a Docker or Compose interpreter like a local one (`PS/tests/run/TestoDebugRunner.kt:61-67`; `PS/PhpToolLauncher.kt:44-52`) | **Partial**: Xdebug in the container must reach PHP Debug on the host (`xdebug.client_host`), and the debug session needs PHP Debug's own `pathMappings` from `testo.pathMappings`. | Until then the Debug profile refuses to start under `testo.commandPrefix` (S10 criterion 22). | later (#499, S10 Q4) |
| F13 | **Fixed test scope per configuration**: a configuration that always runs one directory, file or class (`D:.vitepress/theme/ide/IdeConfig.vue:166-168`) | **Native**: a `scope` entry in a `testo.profiles` profile. | S11 runs a profile over the Test Explorer selection. | later (#499, S11 scope) |
| F14 | **«Include system environment variables»** off (`K/launch/TestoSavedConfiguration.kt:10`) | **Native**: a boolean in `testo.profiles` and the form; the process gets only `testo.env`. | S11 always passes the inherited environment. | later (#499, S11 scope) |
| F15 | **Parallel**: a field held disabled until Testo has the option (`PS/tests/run/TestoTestRunConfigurationEditor.kt:54-58`) | **Native**: a form field and a run-time key once Testo has `--parallel`. | Testo has no option yet. | later (#499, S11 scope) |
| F16 | **Run configuration picker** on the main toolbar: the selected configuration runs from the toolbar buttons | **Native** in part: a named profile can be made the default (`TestRunProfile.isDefault`); a picker in the Testo sidebar toolbar. | S14: the folder's active preset, chosen in the Settings view, is what every built-in profile runs with (the person, #627). | S14 |
| F17 | **Run configurations as project files** (`.run/*.run.xml`, «Store as project file»), the format in `P:src/test/testData/baseline/persistence.txt` | **Native**: presets read from `**/*.run.xml` of each folder, run as test run profiles in every kind; a «Preset» dropdown with «Default», Save, Save As… and Delete in the Settings view; the interpreter name mapped to a path by `testo.phpInterpreters` (S14). | The preset chosen in the dropdown is active for its folder and drives the built-in profiles (F16); its filter applies only to a whole-folder run (S14 Q9). Legacy `.idea/runConfigurations/*.xml` is later. | S14 |
| F18 | **A preset in the run configuration form**: IDEA edits a project-file configuration in the same editor as any other | **Webview**: the S11 form with a second store, the `.run.xml` file. | S14 opens the file in a text editor from «All options…». | later (#627, S14 Q7) |
| F19 | **Every executor on a config, suite or group marker**: Run, Debug, Coverage and Mutation on `new ApplicationConfig`, `new SuiteConfig` and `#[Group]` (`K/tests/TestoTestRunLineMarkerProvider.kt:32,126-128`) | **Native**: more CodeLens entries, or one entry with a kind picker. | The lenses offer Run; a CodeLens run reruns in every kind from the Rerun split button and History (S21). | later (#775, S21 Q2) |

### 2.2 Results: tree, statuses, summary

| # | IDEA feature (source) | VS Code | Parity notes | Slice |
|---|---|---|---|---|
| R1 | **Result tree** built from `nodeId`/`parentNodeId`, root = run verdict, suites/cases/tests, duration per node, `metainfo` as tooltip (`K/tests/console/TestoTestTreeDecorator.kt:82-151`) | **Native** Test Explorer: match each result node to a static item by `locationHint`, otherwise create the item (a data set from a dynamic provider). `metainfo` → `TestItem.description` (shown inline). | **Partial**: `TestItem` has no tooltip, so the PHPDoc summary shows inline, not on hover. The Test Explorer tree is per workspace, not per run, and has no root verdict node. A per-run tree comes with the Testo panel (R4). | S1 |
| R2 | **8 status icons** in the tree, verdict icons on the root (`K/TestoIcons.kt:22-31`; `P:src/main/resources/icons/status/`) | **Not possible** in Test Explorer: it allows no per-item icons, only its own passed/failed/errored/skipped states (mapping in §1.4). **Webview** (R4) shows the real icons. | Flaky, risky, cancelled and aborted look like passed, skipped or errored in Test Explorer. State the Testo status in the test's output line. | S1 mapping, S4 icons |
| R3 | **Failure details**: message, stack trace with links, expected/actual diff (`K/tests/console/TestoOutputToGeneralEventsConverter.kt:148-159`) | **Native**: `TestMessage` with `expectedOutput`/`actualOutput` (diff), `location` at the failing line (peek view in the editor), `stackTrace` frames (`TestMessageStackFrame`). | Close to IDEA. | S1 |
| R4 | **Run summary bar**: progress ring → verdict; `n/m total`; one counter per status (hidden at 0) that filters the tree when clicked; elapsed time with a tooltip split into Startup / Tests / Tests, summed / Concurrency boost / Post-processing; assertions in the tooltip (`K/tests/console/TestoProgressAction.kt:46-633`; `K/tests/console/TestoRunTimings.kt:13-34`) | **Webview**: the «Tests» view of the Testo sidebar (`WebviewView`) with a toolbar row, the summary row and the per-run tree with Testo icons; the bottom «Testo Channels» panel view keeps the output tabs (C1–C8) (S12, S22). | Test Explorer shows only `passed/total` and the duration. The panel carries the IDEA layout (mockup `D:.vitepress/theme/ide/IdeRun.vue:411-527`, `IdeCounters.vue:86-128`). | S4 |
| R5 | **Show Passed / Show Ignored** in Testo's sense (hide passed removes flaky too; risky always stays) (`K/tests/console/TestoProgressAction.kt:231-238,660-669`) | **Partial** in Test Explorer (filters «Show Only Failed Tests», «Show Only Executed Tests»). **Webview** panel: exact behaviour. | — | Not planned: left out of S4 (#487, S4 Q2); the counters cover the need. |
| R6 | **Expand / Collapse All** (`K/tests/console/TestoTreeToolbarActions.kt:37-95`) | **Native** in Test Explorer; title buttons of the Tests view (S12). | Same. | S4 |
| R7 | **Too-old Testo**: stop at the first node message without `nodeId` and say what to update (`K/tests/console/TestoProtocolGate.kt`) | **Native**: `window.showWarningMessage`. | Same. | S1 |
| R8 | **buildProblem** as a red line in Output, a notice in All, and a notification, once per `identity` (`K/tests/console/TestoOutputToGeneralEventsConverter.kt:246-264`) | **Native**: `showErrorMessage` + a line in the output. | Same. | S1 |
| R9 | **Rerun from a results-tree node**: Run, Debug, Coverage and Mutation on a test, a case or a class, with its suite, type and filter; no entries on a node without a location (`PS/tests/run/TestoRunConfigurationProducer.kt:67-96`; `K/launch/TestoRunContexts.kt:348-368`; `K/infection/TestoMutationExecutor.kt:14-31`) | **Native**: a `webview/context` menu on the Testo sidebar's Tests view; the node's `TestItem` runs with the built-in profile of each kind, or a named profile. | Same, plus «Run with Configuration…». | S12 |
| R10 | **Run toolbar**: Rerun ▾ (Run, Debug, Coverage, Mutation), Rerun Failed, Stop (`P:src/main/resources/META-INF/plugin.xml:107-121`; `D:.vitepress/theme/ide/IdeRun.vue:266-269,392-393`) | **Native** commands in one toolbar row of the Tests view: Run All, Rerun Failed, Stop, Refresh, Show Test Explorer. | Same: S13 adds the Run All and Rerun split buttons (Run, Debug, Coverage, Mutation). | S12, S13 |
| R11 | **The run shows its windows**: the Run tool window comes up at a run's start with the root «Test Results» selected; Infection's start shows the Mutations tool window (platform behaviour; `K/infection/TestoMutationToolWindow.kt:33-64`) | **Native**: `<view>.focus` with `preserveFocus` for the Testo sidebar's Tests view, the bottom «Testo Channels» view and the Mutations view; the session selects the root. | The sidebar switches at every live run, taking the Explorer away (S22 Q1). | S22 |
| R12 | **Do not show the run's windows**: IDEA's run configuration can turn off «Activate tool window» (platform) | **Native**: a boolean setting. | Every live run shows the Testo views (S22). | later (#774, S22 Q1) |

### 2.3 Console: output tabs and channels

| # | IDEA feature (source) | VS Code | Parity notes | Slice |
|---|---|---|---|---|
| C1 | **Output tab**:<br>• the failure reason and important messages;<br>• for a suite, each test starts with the Testo icon and its name as a link that selects it in the tree (`K/tests/console/TestoChannelsUi.kt:1071-1096,1816-1877`). | **Native** basic: `TestRun.appendOutput(text, location, test)` into the Test Results terminal (ANSI ok, output per test). The API needs `\r\n` line ends, and Testo writes `\n`: convert them, or the output staircases. **Webview**: IDEA-like tab with links in the panel. | Test Results has no tabs, links or cards. | S1 basic, S4 full |
| C2 | **Tabs per channel**, **All**, **Stdout**; tab only when written to; the open tab is kept across selection changes (`K/tests/console/TestoChannelsUi.kt:166-370`) | **Webview** (panel). | Not possible natively. | S4 |
| C3 | **Cards**: header `#N · channel`, test link, metainfo, level coloured by severity; sticky headers; Copy button; at most 300 cards, then a notice (`:1124-1438,1915`) | **Webview**. | Same. | S4 |
| C4 | **Log-level picker** `info +` with the 8 PSR-3 levels (`K/tests/console/TestoLogLevelFilterAction.kt:21-52`) | **Webview** select; default from setting `testo.console.minLogLevel`. | Same. | S4 |
| C5 | **Highlight by channel extension** (`Query.sql`, `Server.log`); Markdown/HTML previews; ANSI colours (`:459-463,1343-1345,1503-1541`) | **Webview** with a bundled highlighter (e.g. Shiki with VS Code themes). | **Partial**: fewer languages than the IDE has; the colours come from the bundled theme, not the user's. | S4c |
| C6 | **Channel flags** `s b n c t` (§1.5) | **Webview** rendering rules. | Same. | S4 |
| C7 | **Channel icons**: file type of the suffix, else the `icon=` hint or name matched to a map, tinted by `color=`, else a stable icon from a pool; preview table under Tools ▸ Testo ▸ Channel Icons (`K/tests/console/ChannelIcons.kt:26-82`; `K/tests/console/TestoShowChannelIconsAction.kt`) | **Webview** with codicons (`@vscode/codicons`) and `vscode-icons`-style file icons; a command shows the map. | **Partial**: icon names differ from IntelliJ `AllIcons`; the map must be re-made for codicons. | S4; the file-type step in S4c |
| C8 | **Metadata tab**: sortable tables of numeric grids, bar/line/pie charts, link, image and artifact cards (`K/tests/console/TestoChannelsUi.kt:497-860`; `P:docs/metadata.md`) | **Webview**. | Same. A large piece of work of its own. | S4b |
| C9 | **Stack-trace folding**: frames after `[internal function]`, repeated frames (`K/ui/TestoStackTraceConsoleFolding.kt:17-37`; `K/tests/console/TestoRepeatedFrameFolding.kt`) | **Webview**: collapsible block. | **Not possible** in the Test Results terminal. | S4 |
| C10 | **File links** in backtraces (`K/tests/console/PhpBacktraceFileFilter.kt:32-38`) | Test Results: whether it makes file paths clickable is not verified; S1 checks it. **Webview**: `vscode.open` on click. | Unverified in Test Results. | S1, S4 |
| C11 | **Retried tests**: the tabs keep only the attempt whose result counts (`D:docs/guide/ide-plugin.md:81`) | Nothing to drop in the extension: the TeamCity output has no attempt handling (no match for `retry` or `attempt` under `T:core/Output/Teamcity/`). Earlier attempts appear only in the HTML report (`T:core/Output/Html/Internal/DocumentBuilder.php:575-598`). | Same, if Testo emits only the kept attempt. S4 checks this with a retried test. | S4 |

### 2.4 Reports

| # | IDEA feature (source) | VS Code | Parity notes | Slice |
|---|---|---|---|---|
| H1 | **HTML report** written on every run, announced by `testoReport` (§1.6) (`K/tests/run/TestoReportFlags.kt:16-35`) | **Native** process side. | Same. | S5 |
| H2 | **Report button**: grey (not ready), blue (ready), green (will open when the run ends); a click during the run arms the open (`K/tests/console/TestoReportAction.kt:53-338`) | **Webview** button in the panel summary row; also a command and a notification «Open report». | Same in the panel. | S5 |
| H3 | **Open in IDE tab or browser**; auto-open after this run / always in this project / in every project; Show in Explorer; Copy path (`:350-605`; `K/tests/console/TestoReportAutoOpen.kt:16-50`) | **Native**: `env.openExternal` on the file. **Webview** (the default, decided in #494, S5 Q2): a `WebviewPanel` tab. A webview cannot open a file URL. The extension must read the HTML, rewrite its asset URLs with `asWebviewUri` (the report folder in `localResourceRoots`), set `webview.html` with `enableScripts`, and add a CSP. Auto-open choices as workspace or user settings. `revealFileInOS`, `env.clipboard`. | **Partial**: the in-editor tab needs the HTML rewrite above, and the report's scripts must pass the webview CSP. | S5 |
| H4 | **JUnit report**: written by default, archived, used by Infection; no button | **Native** process side. | Same. | S5 |

### 2.5 Coverage

| # | IDEA feature (source) | VS Code | Parity notes | Slice |
|---|---|---|---|---|
| V1 | **Coverage run**: flags, engines, level, report paths (§1.9; `PS/coverage/TestoCoverageProgramRunner.kt:69-164`) | **Native**: `Coverage` run profile. | Same. | S6; S16: turbocov as a third engine |
| V2 | **Parsers** (`K/coverage/format/`):<br>• Clover: lines and `cond` branches;<br>• Cobertura: lines and `condition-coverage`;<br>• coverage-xml: executed lines, per-file totals, `<covered by="Fqcn::m">` per test.<br>All formats are merged (`K/coverage/TestoCoverageActivation.kt:42-65`). | **Native**: `TestRun.addCoverage(FileCoverage)`; the coverage profile's `loadDetailedCoverage` returns `StatementCoverage` with nested `BranchCoverage`. | Same data. | S6 |
| V3 | **Editor gutter bars** full/partial/none; popup on a line with hits, branches, covering tests and «Run all N tests» (`K/coverage/editor/TestoCoverageGutterRenderer.kt:54-152`) | **Native**: VS Code paints the coverage gutter and inline counts once coverage is added. | **Partial**: VS Code's own look; no popup listing tests on a line, use CodeLens instead (V5). | S6 |
| V4 | **Coverage panel**:<br>• columns Files / Lines / Branches / Tests / MSI as `85% (17/20)`;<br>• format badges;<br>• toolbar: highlight in editor, gutter covering-tests switch, Run Covering Tests, Mutate, Select Opened File, expand/collapse.<br>(`K/coverage/TestoCoverageViewExtension.kt:41-149`) | **Native** «Test Coverage» view shows statement, branch and declaration % per file and folder. | **Partial**: no Tests or MSI column and no badges. The full table is a **Webview** or a custom `TreeView` with `description` text (recommended: `TreeView`, cheaper). | S6 native; MSI column and Mutate later (#496, S9 Q5) |
| V5 | **Per-test coverage**:<br>• «Covered by tests» CodeLens;<br>• «Run covering tests (N)» gutter icon on methods, functions and classes;<br>• runs via `--filter \Fqcn::m` lists.<br>(`K/ui/TestoCoverageByTestCodeVisionProvider.kt:41-129`; `K/coverage/editor/TestoCoveringTestsLineMarkerProvider.kt:33-81`; `K/coverage/perTest/TestoCoveringTestsLauncher.kt:24-45`) | **Native**:<br>• `FileCoverage.includesTests` + `loadDetailedCoverageForTest` (per-test filter in the coverage view);<br>• a `CodeLensProvider` «N covering tests» that runs them or jumps to one. | Gutter icon → CodeLens (VS Code allows one gutter icon set per decoration, and the gutter is taken by test icons). | S6 |
| V6 | **Coverage button with a checkbox per report**; uncheck one to rebuild without it (`P:docs/coverage/architecture.md:335-342`) | **Partial**: a QuickPick with `canPickMany`, then re-apply. | — | later; S6 chooses formats before the run (#494) |

### 2.6 Mutation testing (Infection)

| # | IDEA feature (source) | VS Code | Parity notes | Slice |
|---|---|---|---|---|
| M1 | **Start**: Run with Mutation (a coverage run, then Infection once all tests pass); Mutation group button over a finished run; Mutate a file or directory from the Coverage view, the editor or the project tree (`K/infection/TestoMutationService.kt:122-137`; `K/coverage/TestoCoverageMutation.kt:44-107`) | **Native**: «Mutation» run profile; Mutate in the panel title over a finished run; commands in editor and Explorer context menus. From the coverage view: M11. | Same, except the coverage view (M11). | S9 |
| M2 | **Requirements**: run exit code 0, not cancelled, coverage-xml + JUnit in its archive (`K/infection/TestoInfectionReports.kt:34-43`); pcntl/posix on Unix (`P:README.md:68-71`) | **Native** checks with a message. | Same. | S9 |
| M3 | **Infection command**:<br>• `--coverage=<dir> --skip-initial-tests --test-framework=testo --teamcity --no-progress --no-interaction --ignore-msi-with-no-mutations --logger-html=… --logger-text=… --log-verbosity=all`;<br>• options: `--threads`, `--only-covering-test-cases`, `--with-uncovered`, `--with-timeouts`, `--mutators`, `--static-analysis-tool`;<br>• scope: covered / `--git-diff-lines [--git-diff-base]` / all / `--filter=#regex#`.<br>Binary search order: next to testo, `vendor/bin/infection`, `tools/infection/vendor/bin/infection`, `infection.phar`, `tools/infection.phar`.<br>(`K/infection/TestoInfectionArguments.kt:44-128`) | **Native** process side. | Same. | S9 |
| M4 | **Progress** from Infection's TeamCity stream:<br>• `testCount` = mutants;<br>• `testSuiteStarted` = file;<br>• `testStarted` = mutant `Mutator (hash)` with `infection://<file>::<start>-<end>` byte offsets;<br>• result from `Mutation result: <x>`;<br>• `mutations.log` gives diffs after exit.<br>(`K/infection/TestoMutationStream.kt:46-139`; `K/infection/TestoMutationTextLog.kt:11-92`) | **Native**: progress via `window.withProgress` and the panel. | Same. | S9 |
| M5 | **Mutations tool window**:<br>• tabs per run, pinnable;<br>• group by file / mutator / status;<br>• Show Only Escaped, mutator filter;<br>• summary MSI / covered MSI / escaped / done-total / time;<br>• details: diff, output, Killed by / Covered by;<br>• files changed since the run are flagged.<br>(`K/infection/TestoMutationPanel.kt`; `K/infection/TestoMutationToolWindow.kt:33-122`) | **Native** `TreeView` «Mutations» (own view container, `mutation.svg` icon) with context menus; diff via `vscode.diff` on virtual documents. Summary and details: **Webview** or tree `description` plus tooltip. | **Partial**: one view instead of tabs per run (use a run picker). | S9; S18: the diff as the view «Mutant Diff» under «Mutations», following the selection; double-click and Enter to the source |
| M6 | **Per-mutant actions**: Rerun (one process per mutant, `--filter=<file> --id=<hash>`), Apply / Revert, Ignore (`// @infection-ignore-all`), Tests submenu, Copy id (`K/infection/TestoMutationService.kt:273-348`; `K/infection/TestoMutationApply.kt:18-79`; `K/infection/TestoMutationIgnore.kt:25-72`) | **Native**: commands + `WorkspaceEdit` (undoable). | Same. | S9 |
| M7 | **Editor marks**: one gutter icon per line, worst status first; escaped code with a wavy underline and an error-stripe mark; menu on click (`K/infection/TestoMutationEditorMarks.kt:130-292`) | **Native**:<br>• `TextEditorDecorationType` with `gutterIconPath` (status SVGs) and wavy `textDecoration`;<br>• `overviewRulerColor`;<br>• hover via `HoverProvider`;<br>• actions via CodeLens or Code Actions. | **Partial**: a gutter icon is not clickable in VS Code; actions move to hover links and Code Actions. | S9; S18: «Mutants on This Line…» on a right-click of the line number |
| M8 | **Infection HTML report** in a tab or the browser; needs a CDN (`D:docs/guide/ide-plugin.md:191-193`) | **Webview** with a CSP that allows the CDN, or the browser. | Same. | S9 |
| M9 | **MSI column** in the Coverage view (`K/infection/TestoMutationArchive.kt:19-37`) | Custom coverage tree (V4). | Not possible in the native coverage view. S9 shows MSI per file in the Mutations view. | later (#496, S9 Q5) |
| M10 | **History of mutation runs** with the run they mutate (`K/infection/TestoMutationArchive.kt:46-322`) | Same archive as Y1 (S7). | Same. | S9; S15: a collapsible view «Mutation Runs» in the Mutations container; S17: expanded by default |
| M11 | **Mutate Selected** in the Coverage view: a file or folder of the shown coverage run (`K/coverage/TestoCoverageMutation.kt:44-50`) | Needs the custom coverage tree (V4): whether the native view takes extension menu items is not verified. | Mutate a file or folder from the editor and the Explorer instead (S9). | later (#496, S9 Q5) |
| M12 | **Mutation cell** in the reports row: a live ring with the escaped count and elapsed time, the options dropdown, this run's mutation history (`K/infection/TestoMutationCell.kt:58-64,249`) | **Webview** cell in the panel's summary row. | S9 puts its actions in the panel title; no ring. | S17: its options dropdown as the view «Infection Options» in the Mutations container; the cell and its ring stay later (#496, S9 scope) |
| M13 | **Mutation readiness before a click**: the Mutation button is disabled with the reason as its tooltip (`K/infection/TestoMutationCell.kt:207-215`; `B:175-178`) | **Native**: a setup check list in the Mutations view (driver, Infection, adapter, config, a ready run) with a fix per failed check. | More than IDEA: install and config actions; IDEA has none. | S13 |
| M14 | **Adapter version check**: `testo/bridge-infection` against the Testo and Infection versions | **Native**: read `composer.lock`. | — | later (#617, S13 scope) |

### 2.7 Run history and replay

| # | IDEA feature (source) | VS Code | Parity notes | Slice |
|---|---|---|---|---|
| Y1 | **Archive of every run**: `output.log` (JSON lines), `run.json` (command, executor, timings, statuses, exit code, versions), `tests.txt`, `reports/`, `metadata/` (files ≤ 32 MB) (`K/runs/TestoRunStore.kt:36-43`; `K/runs/TestoRunManifest.kt:40-89`) | **Native** storage in `ExtensionContext.storageUri`. | Same. No shared archive format with IDEA in the first version (§3 Q6, decided). | S7 |
| Y2 | **Retention**: keep the newest N (5/10/20/50, default 10); locked runs never pruned; Keep / Do Not Keep / Lock per run (`K/runs/TestoRunStore.kt:130-214`) | **Native** setting `testo.history.keep` (any whole number from 1, default 10; decided in #496, S7 Q3) + commands. | Same. | S7 |
| Y3 | **Test History list**: name, date, `N total, k failed`, coloured kind icon, lock overlay; Clear (`K/runs/TestoRunHistoryGroup.kt:31-131`) | **Native** `TreeView` «History» in the Testo sidebar (S12 Q5; it was in the Testing sidebar after #496, S7 Q1); icons via `ThemeIcon` + `ThemeColor`. | **Partial**: no icon overlays; use the description text. A view instead of IDEA's popup. | S7 |
| Y4 | **Replay**: an archived run opens as a full console without running anything; rerun with its executor (`K/runs/TestoRunReplayProfile.kt:39-193`) | **Webview** panel fed from `output.log` through the same parser. Optionally also `TestController.createTestRun(…, persist=false)` to show it in Test Results. | **Partial**: Test Explorer would mark items with old results; keep replays to the panel. Coverage and Rerun Failed of a replay: Y7, Y8. | S7 |
| Y5 | **Export / import** a run as a zip; imported run comes locked; Show in Explorer (`K/runs/TestoReplayGroup.kt:74-158`) | **Native** commands (`showSaveDialog`, `showOpenDialog`, `revealFileInOS`). | Same. | S7 |
| Y6 | **Show history** CodeLens on a test that appears in an archive: popup with Load replay / Repeat run (`K/ui/TestoHistoryCodeVisionProvider.kt:27-75`) | **Native** `CodeLensProvider` + QuickPick with item buttons. | Same. | S7 |
| Y7 | **Coverage of a replay**: opening a run applies its own captured coverage reports, or clears the view when it has none (`K/runs/TestoRunReplayProfile.kt:157-182`) | **Native**: a `Coverage` test run fed from the archived reports. | — | later (#496, S7 Q4) |
| Y8 | **Rerun Failed from a replay** (`K/runs/TestoRunReplayProfile.kt:103-108`) | **Native** command over the replay's failed location keys. | S7 gives Repeat Run only. | later (#496, S7 Q4) |

### 2.8 Editor helpers

| # | IDEA feature (source) | VS Code | Parity notes | Slice |
|---|---|---|---|---|
| E1 | **Live templates** `test`, `data`, `bench` in a class body of a Testo file (`P:src/main/resources/liveTemplates/Testo.xml:2-61`) | **Native** `contributes.snippets` for `php`. | **Partial**: snippets have no «inside a Testo class» context; they show in every PHP file. Prefix them (`testo-test`…) or register a `CompletionItemProvider` that checks the context (recommended). | S8 |
| E2 | **File template** «Testo Test»; **New Testo Test from class**; **Generate ▸ Test Method** (`P:src/main/resources/fileTemplates/`; `PS/tests/actions/TestoNewTestFromClassAction.kt`; `PS/actions/TestoGenerateTestMethodAction.kt:14-50`) | **Native**: commands with `WorkspaceEdit`; «Generate test method» as a Code Action. | The PSR-4 target folder must come from `composer.json` `autoload-dev`. | S8 |
| E3 | **Inspection**: `#[Group]` with no names, blank or padded, `!`-prefixed, or with a comma (`PS/tests/inspections/TestoGroupNameInspection.kt:18-41`; `K/tests/inspections/TestoGroupNameProblems.kt:9-15`) | **Native** `DiagnosticCollection` from the parser. | Same. | S8 |
| E4 | **Group / suite / type pickers** from the Groups index (`K/index/TestoGroupsIndex.kt:53-75`) | **Native**: groups as `TestTag`s (Test Explorer filter `@<controllerId>:<tag>`, e.g. `@testo:db`); QuickPick in the settings form; suite, type and group choices with free input in the Settings view and the run configuration form, and group names completed inside `#[Group]` (S20). | Tags give a filter IDEA lacks. | S2, S20 |
| E5 | **Inspection suppressor**: no «unhandled exception» warning for `@throws AssertionException` (`K/tests/inspections/TestoInspectionSuppressor.kt:10-26`) | **Not possible**: the warning comes from another extension (Intelephense, PHP Tools), which offers no suppression API. | Dropped. | — |
| E6 | **Implicit usage**: tests and test classes are not reported as unused (`K/references/TestFunctionImplicitUsageProvider.kt:6-14`) | **Not possible**: same reason as E5. | Dropped. | — |
| E7 | **Test-file icons** in the project tree (`K/ui/TestoIconProvider.kt:21-49`) | **Partial**: a `FileDecorationProvider` badge (up to 2 characters, a colour) on test files. Real icons need a file icon theme, which would replace the user's theme. | Badge only. | S8 |
| E8 | **File type**: `testo`, `testo.php`, `testo.bat` as PHP (`P:src/main/resources/META-INF/plugin.xml:20-22`) | **Native**: `contributes.languages` `filenames: ["testo"]` for `php`. `testo.php` is PHP by its extension. | `testo.bat` stays a batch file (decided in #496, S8 Q9; §6). Not built in S1. | S8 |
| E9 | **Spellchecker word** `testo` | **Not needed**: VS Code has no built-in spellchecker. | Dropped. | — |
| E10 | **Xdebug «Add file to skipped paths»** on debug frames (`P:src/main/resources/META-INF/plugin.xml:169-175`) | **Not possible**: the frames belong to the PHP Debug extension; its `skipFiles` launch setting is the equivalent. | Dropped. | — |
| E11 | **Edit template** of Generate ▸ Test Method (`PS/actions/TestoGenerateMethodActionBase.kt:92-103`) | **Native**: a setting or a snippet file the user edits. | — | later (#496, S8 Q6) |
| E12 | **Suppress actions** of the `#[Group]` inspection: for the file, a statement, a PhpDoc comment… (`BL/group-name-inspection.txt:13`) | **Native**: a Code Action that writes a suppress comment the diagnostics provider reads. | — | later (#496, S8 Q6) |
| E13 | **Test-to-subject navigation** (Go to Test / Go to Subject) from `testFrameworkType` (`P:src/phpstorm/resources/META-INF/testo-php.xml:29-30`) | **Native**: commands with a file-name rule and the PSR-4 mapping of E2. | — | later (#496, S8 Q6) |
| E14 | **Code Vision toggles** for the history and covering-tests lenses in Settings › Editor › Inlay Hints (`P:src/main/resources/META-INF/plugin.xml:37-45`; `B:93-94`) | **Native**: `testo.codeLens.run`, `.history`, `.coveringTests`, also in the Settings view. | Same, plus the run lenses. | S13 |
| E15 | **Method names in `Covers` and `DataProvider`**: none in IDEA, which registers no completion or reference contributor for an attribute argument (`P:src/main/resources/META-INF/plugin.xml`; #777) | **Native**: a completion and a definition provider for the method names in `#[Covers(X::class, '…')]` and in `DataProvider('…')` or `DataProvider([X::class, '…'])`, over discovery's workspace index. | Beyond IDEA, at the person's request. Classes the index does not hold get nothing (E21). | S24 |
| E16 | **Paths in `TestRectorFixtures`**: none in IDEA (#777) | **Native**: the S19 links, completion and warnings for the paths in `#[TestRectorFixtures(…)]`, against the rule file's folder; folders and `*.php.inc` files offered; a warning on a path outside the run directory. | Beyond IDEA, at the person's request. | S24 |
| E17 | **Method names in `#[Bench]` callables** (`T:plugin/bench/Bench.php`): none in IDEA | **Native**: the S24 lookup for `[self::class, '…']` pairs. | — | later (#777, S24 scope) |
| E18 | **`#[DataSet]` keys** as the test's parameter names (`T:plugin/data/src/DataSet.php`): none in IDEA | **Native**: completion of the parameter names as string keys. | — | later (#777, S24 scope) |
| E19 | **`#[VCR]` cassette names** (`T:bridge/vcr/VCR.php`): none in IDEA | **Native**: a link to the cassette file, once its naming is confirmed. | — | later (#777, S24 scope) |
| E20 | **A warning on a `Covers` or `DataProvider` method that does not exist**: none in IDEA | **Native**: a `DiagnosticCollection` over the S24 lookup. | Testo skips a missing `Covers` method and fails a missing provider at run time. | later (#777, S24 scope) |
| E21 | **`Covers` and `DataProvider` for classes outside the index** (`vendor/`, files `testo.include` leaves out): none in IDEA | **Native**: composer PSR-4 mappings and a file read. | S24 uses the index only (S24 Q1). | later (#777, S24 Q1) |

---

## 3. Decisions

All seven questions were decided by the lead on 2026-12-23 and recorded in the team's «decisions» topic. Q2–Q7 take the recommended answer. Each entry keeps its reason, so a later change can be argued against it.

1. **Q1, test discovery: tests are discovered with `web-tree-sitter` and the `tree-sitter-php` WASM grammar**, the grammar the Zed extension uses (`Z:languages/php/runnables.scm:84-362`). The rejected option was the pure-JS `php-parser` (glayzzle).

   Why this choice:
   - it is tolerant of broken code;
   - it has ranges on every node;
   - the Zed queries are a starting point.

   Name and `use` resolution, and the cross-file index (F1), are still written by hand.
2. **Q2, minimum Testo version:**
   - the hard gate stays on `nodeId`, which means 0.10.39 (§1.7);
   - the README and the marketplace text recommend 0.10.40, which brings `status`, `assertions` and `testCount` (`T:CHANGELOG.md:448`);
   - below 0.10.40, the status is inferred from the message kind, as IDEA does (§1.4).

   It sets the S1 test fixtures and the version gate.
3. **Q3, Test Explorer outcomes:** flaky and risky → `passed`; cancelled → `skipped`; aborted → `errored`, as in §1.4. It sets what a user sees as green or red, and S1's criteria.
4. **Q4, configurations:**
   - S1: one set of `testo.*` workspace settings;
   - S11: named profiles from a `testo.profiles` setting, each a `TestRunProfile`.

   The shape of the settings is a public interface and is hard to rename later.
5. **Q5, debug:** through the PHP Debug extension (`xdebug.php-debug`), as an optional dependency, with a clear message when it is missing. This shapes S3.
6. **Q6, run archives:** not compatible with IDEA's export zip in the first version. Our own layout, modelled on IDEA's `run.json` and `output.log`. Compatibility would bind S7 to the IDEA manifest format v6.
7. **Q7, the Testo panel webview:** plain TypeScript with `@vscode/codicons` and `@vscode-elements/elements`; the webview UI toolkit is deprecated. This sets the size and build of S4.

## 4. Build order (vertical slices)

Each slice can be checked on its own and ends with something a user can see. «Needs» names what must land first. Before a slice is built it gets its own triage and, where the triage says so, a spec with acceptance criteria and the person's approval.

| # | Slice | What a user gets | Needs | Check |
|---|---|---|---|---|
| **S1** | **Discover and run in Test Explorer** | <ul><li>Classes, methods and functions of Testo files appear in the Testing view.</li><li>The gutter has run icons.</li><li>Run all, a file, a class or a test.</li><li>Live results with the status mapping (§1.4).</li><li>Failure message with diff, location and stack.</li><li>Output per test.</li><li>Cancel.</li><li>Rerun Failed.</li><li>The «too old Testo» and `buildProblem` messages.</li></ul>Settings: `testo.php` (PHP binary), `testo.executable` (default `vendor/bin/testo`), `testo.config`, `testo.cwd`, runner options. | #485 skeleton; Q2, Q3 | Unit tests: TeamCity parser and unescaping, `nodeId` tree, `\n`→`\r\n` for `appendOutput`, command builder (port `BL/command-run.txt`), discovery (port the simple cases of `BL/gutter.txt`). Integration: run against `P:playground` with a real `vendor/bin/testo`. |
| S2 | Full discovery and selectors | <ul><li>Data providers and data sets on `yield` lines.</li><li>`#[TestInline]` and `#[Bench]` items.</li><li>Rector fixtures.</li><li>Inheritors of abstract cases.</li><li>Groups as tags.</li><li>CodeLens: run group, run suite, run config.</li><li>Dynamic data sets from run output.</li></ul> | S1 | Port the rest of `BL/gutter.txt`, `BL/producer.txt`, `BL/run-contexts.txt`. |
| S3 | Debug profile | Debug any test item with Xdebug through the PHP Debug extension. | S1; Q5 | A manual check on the stand: a breakpoint in a test is hit. Command-builder unit test for the Xdebug flags. |
| S4 | Testo panel (summary, per-run tree, channels) | <ul><li>A «Testo» panel with the summary row: ring, 8 counters as filters, time tooltip.</li><li>The per-run tree with the Testo status icons.</li><li>Output / All / Stdout / channel tabs with cards.</li><li>The level picker, channel flags and icons, stack folding.</li></ul> | S1; Q7 | Unit tests: channel flag rules, level filter, timings maths. Webview snapshot tests. |
| S4b | Metadata tab | Tables, charts, link, image and artifact cards. | S4 | Port the cases of `P:docs/metadata.md`. |
| S4c | Channel highlighting | Highlighting by channel extension (`Query.sql`), Markdown/HTML previews, file-type channel icons (C5, C7). | S4 | Decided out of S4 in #487 (S4 Q3): a highlighter adds megabytes to the bundle. |
| S5 | Reports | <ul><li>HTML and JUnit written each run.</li><li>A report button with grey, blue and green states.</li><li>Open in a tab or the browser; auto-open choices.</li></ul> | S1 (S4 for the button) | Unit: `testoReport` parsing, mtime rule. Manual: the report opens. |
| S6 | Coverage | <ul><li>A Coverage profile with Clover, Cobertura and coverage-xml.</li><li>Native coverage view and gutter.</li><li>Per-test coverage.</li><li>«N covering tests» CodeLens and run.</li></ul> | S1 | Port `P:src/test/testData/coverage` parser fixtures. |
| S7 | Run history and replay | <ul><li>The archive, retention, Keep / Do not keep / Lock.</li><li>A history view; replay into the panel; export and import.</li><li>«Show history» CodeLens.</li></ul> | S4 | Unit: archive write/read, retention. Replay equals live for a recorded `output.log`. |
| S8 | Editor helpers | <ul><li>The `testo` file opens as PHP.</li><li>Snippets with Testo context, a new test from a class, generate a test method.</li><li>`#[Group]` diagnostics.</li><li>Test-file badge, Run with arguments, `testo` task provider.</li></ul> | S1 (parser), S2 (Testo rules) | Unit: diagnostics cases from `TestoGroupNameProblems`. |
| S9 | Mutation testing | <ul><li>A Mutation profile; Infection over a run's reports.</li><li>Progress; the Mutations tree.</li><li>Diff, apply, revert, ignore, rerun.</li><li>Editor marks, the report, MSI per file.</li></ul> | S6, S7 | Port `P:src/test/kotlin/…/infection` fixtures; a stand run with Infection installed. |
| S10 | Docker Compose and path mapping | <ul><li>Runs inside a container without Dev Containers.</li><li>Paths in results, stack frames, coverage, reports and mutants mapped back.</li><li>Cancel stops PHP in the container.</li></ul>Spec `docs/specs/s10-docker-path-mapping.md` (slices S10.1–S10.3). | S1 (S10.1); S5, S6, S7 (S10.2); S9 (S10.3) | Unit: mapper, command and wrapper, cancel plan, staging. Stand: a Compose service on Windows and Linux. |
| S11 | Run configuration form | <ul><li>Named profiles in every kind.</li><li>An IDEA-like settings form: Test runner, Command line, Filter, Reports, Coverage and Mutation sections, each field naming its CLI flag.</li></ul>Spec `docs/specs/s11-run-configurations.md` (slices S11.1–S11.3). | S1 (S11.1); S2, S4, S5 (S11.2); S6, S7, S9, S10 (S11.3); Q4 | Unit: profiles, settings → argv for every field, the form model. Extension test: profiles from both lists; the form saves each list to its source. |
| S12 | Testo sidebar | <ul><li>Sections Settings, Tests and History in the Testo container.</li><li>The run's tree with statuses and a compact toolbar in the sidebar; a right-click rerun in every mode.</li><li>The bottom panel keeps the output tabs only.</li></ul>Spec `docs/specs/s12-sidebar.md` (slices S12.1–S12.4). | S4, S7, S11 | Unit: the manifest, the session with two views, node targets, the sidebar fields. Extension test: each rerun command runs its item with its profile. Stand: the context menu, a 250 px sidebar. |
| S13 | Run modes and mutation setup | <ul><li>Settings to hide each Testo lens.</li><li>Run All and Rerun of the shown run in every mode.</li><li>Coverage wherever Mutation sits beside a run.</li><li>A mutation setup check with fixes, and clearer notices.</li></ul>Spec `docs/specs/s13-run-modes-and-mutation-setup.md` (slices S13.1–S13.5). | S7, S9, S11, S12 | Unit: manifest, lens keys, repeat with a kind, setup checks. Extension test: each entry starts its profile. Stand: setup on a fixture copy without Infection. |
| S14 | Run presets | <ul><li>IDEA's `.run.xml` presets as test run profiles.</li><li>A preset dropdown with «Default» in the Settings view.</li><li>Save, Save As… and Delete in IDEA's format.</li><li>Quick fields: PHP interpreter, configuration file, coverage engine and level, the filter group.</li></ul>Spec `docs/specs/s14-run-presets.md` (slices S14.1–S14.4). | S11, S12, S13.1 | Unit: reader and writer against the PhpStorm baselines. Extension test: a preset's profiles and command. Stand: a preset saved here opens in PhpStorm. |
| S15 | Mutation run history | <ul><li>A collapsible view «Mutation Runs» under «Mutations»: every kept and running mutation run, pinned first, newest first.</li><li>A click shows the run; Pin, Open Mutation Report, Rerun Mutation Testing, Reveal Test Run.</li></ul>Spec `docs/specs/s15-mutation-run-history.md` (slices S15.1, S15.2). | S9, S12 | Unit: manifest, row text. Extension test: rows from archived runs, click, updates. |
| S16 | turbocov | <ul><li>The coverage engine `turbocov`, with `testo.coverage.turbocovPaths` for `turbocov.collect_paths` and `turbocov.branches=1` at branch or path level.</li><li>Its `php -m` probe, a warning when Xdebug is loaded next to it, and `Turbocov` in presets.</li></ul>Spec `docs/specs/s16-turbocov.md` (slice S16.1). | S6, S14 | Unit: settings, PHP options, probe, setup check, empty-coverage message, preset field. |
| S17 | Infection options | <ul><li>A collapsible view «Infection Options» first in the Mutations container: Mutate, Git base, Threads and three flags, written on change, with «Edit Infection Options…» for the rest.</li><li>An active preset shows its values read-only.</li><li>«Mutation Runs» expanded by default.</li></ul>Spec `docs/specs/s17-infection-options.md` (slices S17.1, S17.2). | S12, S14, S15 | Unit: manifest, rows. DOM and extension tests: writes, invalid value, outside change, the link. |
| S18 | Mutant diff | <ul><li>A view «Mutant Diff» under «Mutations» that shows the selected mutant's snippet, unified or side by side, with Apply/Revert and «Open Diff in Editor».</li><li>A click selects; double-click and Enter open the source at the mutant's column.</li><li>«Mutants on This Line…» on a right-click of a marked line number.</li></ul>Spec `docs/specs/s18-mutant-diff.md` (slices S18.1–S18.3). | S9 | Unit: manifest, snippet diff, double-click timing, column. DOM test: modes and texts. Extension test: Enter to the column; apply, revert, ignore, undo. |
| S19 | Config lenses and config paths | <ul><li>«Run all» above `new ApplicationConfig` and «Run suite X» above `new SuiteConfig` in every file that creates a config, with that file as `--config`.</li><li>Paths in `FinderConfig` and in a suite's `location` as links, with folder completion and a missing-path warning (beyond IDEA, at the person's request).</li></ul>Spec `docs/specs/s19-config-lenses.md` (slices S19.1, S19.2). | S2, S13.1 | Unit: lenses per file, path entries and candidates. Extension test: a second config's lens and argv; link, warning and completion in `testo.php`. |
| S20 | Filters on «Default» and known values | <ul><li>Filter fields editable on «Default» as folder settings, sent only when the whole folder runs.</li><li>Suites, Types and Groups offer the project's values, with free input, in the Settings view and the run configuration form.</li><li>Group names completed inside `#[Group]`.</li></ul>Spec `docs/specs/s20-filters-and-group-names.md` (slices S20.1–S20.4). | S2, S14 | Unit: write target, choices, argv per run kind, suite names, completion. Extension test: choices follow a config edit; completion across files. |
| S21 | A CodeLens or «Run with Arguments» run reruns in every kind | <ul><li>A CodeLens run reruns in Run, Debug, Coverage or Mutation, and Rerun repeats it in its recorded kind.</li><li>«Run with Arguments» reruns in a kind through its input box, filled with the arguments.</li></ul>Spec `docs/specs/s21-scope-rerun.md` (slices S21.1, S21.2). | S2, S7, S8, S13 | Unit: the kind of a scope rerun; refusal under a prefix. Extension test: a lens run rerun with Coverage; the box named Debug. |
| S22 | A run shows the Testo views | <ul><li>A live run shows the Testo sidebar's Tests view and the bottom panel, named «Testo Channels», keeping the focus.</li><li>Every run starts with the root selected, so the channels show the whole run.</li><li>Infection's start shows the Mutations view.</li></ul>Spec `docs/specs/s22-run-focus.md` (slices S22.1, S22.2). | S4, S9, S12 | Unit: the session's reveals and root selection, the manifest. Extension test: the views visible after a run and after Infection's start. |
| S23 | A picked suggestion becomes a tag | <ul><li>A pick from the offered values of a tag field adds its tag at once, in the Settings view and the run configuration form.</li><li>Typing still needs Enter; a value already tagged is not offered again.</li></ul>Spec `docs/specs/s23-tag-pick.md` (slice S23.1). | S11, S14, S20 | Unit (happy-dom): a pick adds, typing does not, tags not offered. Release list: a pick in VS Code. |
| S24 | Completion and links in Testo attribute arguments | <ul><li>Method names completed and linked in `#[Covers]` and `DataProvider`, from the workspace index.</li><li>Paths in `#[TestRectorFixtures]` as links, with completion and missing or outside-path warnings.</li></ul>Spec `docs/specs/s24-attribute-completion.md` (slices S24.1–S24.3). | S2, S19, S20 | Unit: lookup, provider forms, enums in the index, fixture paths. Extension test: `Covers(Grader::class, '')` offers `grade` and goes to it; a fixture link, its completion and warning. |

The first slice to hand out is S1. It overlaps with #485 (the skeleton that «discovers and runs Testo tests in the Test Explorer»). Recommended: #485 builds the skeleton and S1 as written here. All questions S1 depends on (Q1, Q2 and Q3) are decided.

## 5. Icons and visual parity

| Icon | Where in IDEA | Reuse in VS Code |
|---|---|---|
| `status/{passed,flaky,failed,error,risky,aborted,cancelled,skipped}.svg` + `_dark` | result tree, counters (`P:src/main/resources/icons/status/`) | **Yes**: panel webview, Mutations and History tree views (`iconPath` `{light, dark}`), mutant gutter decorations. Not in Test Explorer (R2). |
| `status/{success,failure,successCancelled,failureCancelled}.svg` + `_dark` | run verdict | **Yes**: panel summary ring, history entries. |
| `testo/icon.svg` + `_dark` | replay tab, Output inlay | **Yes**: Testo panel container icon, Output headers. The activity-bar/panel icon must be a single-colour SVG: check that it renders monochrome. |
| `testo/mutation.svg`, `testo/mutationRun.svg` + `_dark` | Mutations tool window, Run with Mutation | **Yes**: Mutations view container, «Mutate» commands (`contributes.commands[].icon`). |
| `php/{file,class,classAbstract,function}.svg` + `_dark` | test-file icons | **No**: VS Code does not let an extension change file icons without a whole icon theme (E7). |
| `META-INF/pluginIcon.svg` | marketplace icon | **Yes**: convert it to the 128×128 PNG that `package.json` `icon` requires. |
| Platform icons (rerun, history, report, coverage, filter, expand, …) | IntelliJ `AllIcons` | **No**: use the matching codicons (`debug-rerun`, `history`, `file-code`/`preview`, `coverage`, `filter`, `expand-all`, …). The docs mockup copies in `D:.vitepress/theme/ide/icons/` draw IntelliJ icons; leave them out. |

- **Licence.** The IDEA plugin and this repository share the BSD 3-Clause licence with the same copyright holder (`P:LICENSE:1-3`, `LICENSE:1-3`).
- **The SVGs are identical.** All 24 status SVGs are byte-identical to the docs mockup copies (`D:.vitepress/theme/ide/icons/`), so one set serves both.
- **Colours.**

  | Status colour | Light | Dark |
  |---|---|---|
  | Red | `#DB5860` | `#C75450` |
  | Green | `#59A869` | `#499C54` |
  | Amber | `#EDA200` | `#F0A732` |
  | Grey | `#6E6E6E` | `#AFB1B3` |

  In the webview, prefer the `--vscode-testing-icon*` theme colours for passed and failed, so that themes apply. Keep the Testo amber and grey for statuses VS Code does not have.
- **Layout reference.** The docs mockups are the reference for the panel: `IdeRun.vue` (toolbar, tree), `IdeCounters.vue`, `IdeChannels.vue`, `IdeReport.vue`, `IdeHistory.vue`, `IdeConfig.vue`.

## 6. Discrepancies found (for the IDEA plugin and docs owners, not blocking)

- `--data-provider` is sent by `K/launch/TestoCommandLine.kt:61-64`, but Testo's `run` has no such option (`T:bridge/symfony-console/src/Command/Run.php:85-201`).
- A coverage run builds the command with the debugger on, so a PCOV run also gets Xdebug debug flags (`PS/coverage/TestoCoverageProgramRunner.kt:135-140`; `BL/command-coverage.txt:15-23`).
- The docs list Turbocov as a coverage engine (`D:docs/guide/ide-plugin.md:226`); the plugin offers only Xdebug and PCOV.
- The docs say a mutant's gutter menu has a Tests submenu (`D:docs/guide/ide-plugin.md:174-181`); in code only the tree's context menu has it (`K/infection/TestoMutationEditorMarks.kt:228-263`).
- The docs say a class-level `#[Test]` makes only public `void`/`never` methods tests (`D:docs/plugins/test.md:14`); the plugin does not check the return type. The naming convention also covers `test*` free functions (`D:docs/plugins/convention.md:14-15`); the plugin needs `#[Test]` on functions. The docs' provider example is not static (`D:docs/plugins/data.md:52`); the plugin needs `public static`. The VS Code extension should follow Testo's own rules where they differ: confirm in S1/S2 specs.
- A `new SuiteConfig` in a file that returns a list of suites runs with `--config` set to that file (`K/launch/TestoRunContexts.kt:68-75`), which Testo refuses: the config file must return an `ApplicationConfig` (`T:core/Application/Application.php:81-90`, Testo 0.10.63). S19 runs it through the config that requires it.
- `<?php` in `testo.php` is said to carry a run icon (`D:docs/guide/ide-plugin.md:24`); not found in plugin code.
- The `bench` live template inserts a bare `#[Bench]` (`P:src/main/resources/liveTemplates/Testo.xml:44`), but `Bench::__construct` requires `$callables` (`T:plugin/bench/Bench.php:97`), so the attribute fails when Testo builds it. S8 inserts `#[Bench(callables: [...])]` (#496, S8 Q8).
- `testo.bat` is mapped to PHP (`P:src/main/resources/META-INF/plugin.xml:20-22`), but Testo's `testo.bat` is a batch script (`T:bridge/symfony-console/bin/testo.bat:1`), so the mapping takes its batch highlighting away. S8 maps only `testo` (#496, S8 Q9).
