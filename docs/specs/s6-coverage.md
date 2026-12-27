# Spec S6: coverage

| | |
|---|---|
| Version | 0.4 (#787: criterion 3, `auto` sends `branch` for turbocov too, the person's decision through `S16:` 0.3; 0.3 and earlier: no note) |
| Date | 2026-12-28 |
| Status | Approved |
| Approved by | the lead, under the person's delegation, 2026-12-23 (#494, note rev 13); v0.4: the person, 2026-12-28 (#787), their pick on the dashboard: «Yes, auto collects branches for turbocov too», to the question «Should «auto» collect branches for turbocov too, under the same report condition?» |
| Item | #494 (parent #490), #787; map `docs/feature-map.md` rows F5, V1–V6, slice S6, §1.6, §1.7, §1.9 |

Prefixes:

| Prefix | Source |
|---|---|
| `P:` | IDEA plugin repo root `github.com/j-plugins/testo-plugin` @ `24f4fb0` |
| `K:` | `P:src/main/kotlin/com/github/xepozz/testo/` |
| `PS:` | `P:src/phpstorm/kotlin/com/github/xepozz/testo/phpstorm/` |
| `O:` | `P:src/openide/kotlin/com/github/xepozz/testo/openide/` |
| `T:` | Testo `github.com/php-testo/testo` @ `87e0b160`; `C:` is `T:plugin/codecov/src/` |
| `V:` | this extension, `main` @ `d8f56c9` |
| `API:` | `@types/vscode` 1.100 `index.d.ts` |
| `S5:` | `docs/specs/s5-reports.md` v0.4 |
| `S16:` | `docs/specs/s16-turbocov.md` 0.3 |

## Goal

A coverage run of any Test Explorer item fills VS Code's own coverage view and editor gutter from Testo's reports, shows which tests cover each file and line, and lets the user run the tests that cover a method or function.

## Scope

**In scope:** a Coverage run profile; the report, level, option and engine arguments; reading Cobertura, Clover and coverage-xml; merging them; file, line, branch and per-test coverage in VS Code; reports announced by a `testo.php` writer (Q1); the «N covering tests» CodeLens; the settings `testo.coverage.*`.

**Out of scope:** a Tests or MSI column and format badges in the coverage view (map V4; MSI is S9); choosing reports after the run (map V6, later; Q2); declaration coverage; path mappings for containers (S10); Mutate from the coverage view (S9); a settings form (S11). The run folders, the version reader and the `testoReport` event come from S5.

## Assumptions

1. **Testo picks the driver:** turbocov when usable, else PCOV whenever loaded, without checking `pcov.enabled`, else Xdebug in `coverage` mode (`C:Internal/CoverageActivation.php:239-246,300-310`). The extension only enables an engine.
2. **Flags.** `--coverage-clover`, `--coverage-cobertura` and `--coverage-xml` exist since Testo 0.10.17; `--coverage-level` since 0.10.41 (commit `addbb760`). A bare `--coverage` fails without a driver (`T:bridge/symfony-console/src/Command/Run.php:140-200`).
3. **A covering test is `Class::method`, or a free function's FQN**, the concrete class for an inherited test, one name for all data sets (`C:Internal/Middleware/CoverageTestInterceptor.php:136-138`; `T:core/Core/Context/Identity/TestIdentity.php:141-144`).
4. **coverage-xml lists only executed lines that have a covering test;** `<totals><lines total>` counts the executable lines (`C:Report/PhpUnitXmlReport.php:96-100,222`). Hit counts are 0 or 1 (`K:coverage/format/CloverCoverageParser.kt:24`).
5. **Paths.** With no `src` in `testo.php` (the default, `T:core/Application/Config/ApplicationConfig.php:35`) there is no source root: Cobertura writes `<source>.</source>` and absolute `filename`s for files outside the root (`C:Report/CoberturaReport.php:33,73,130-133`); coverage-xml takes the working directory as root and names a file outside it by a slug such as `C__Users_….xml` (`C:Report/PhpUnitXmlReport.php:48,133-134`). Clover writes the driver's native path (`C:Report/CloverReport.php:95`); the others use `/`.
6. **Reports set in `testo.php` run beside the flag reports** (`C:Internal/CoverageActivation.php:40`; `C:CodecovPlugin.php:117`) and are announced at session start when a driver exists, as `clover`, `cobertura` and `coverage-xml` (`<dir>/index.xml`) (`C:Internal/CoverageActivation.php:193,205-206`; `C:Report/PhpUnitXmlReport.php:86-88`).

## Current state

- **Profiles.** Only a Run profile is registered (`V:src/extension.ts:26`); no report announcements are read (`V:src/testo/runReader.ts:5-39`).
- **Processes.** A run starts one or two Testo processes per workspace folder (`V:src/testo/commandLine.ts:55-57`; `V:src/vscode/testRunner.ts:26-31`). Test ids use `normalizePath`: `/` and a lower-case drive letter (`V:src/testo/locationHint.ts:45-52`).
- **IDEA arguments.** One flag per enabled format, else a bare `--coverage` (`K:launch/TestoCoverageArguments.kt:14-16,25-27,53-57`). Level «auto» sends `branch` only for Xdebug with Cobertura or Clover (`:45-50`). Defaults: Xdebug, Cobertura and coverage-xml on, Clover off, options `--type=!bench` (`K:launch/TestoRunSelection.kt:32-37,99`). `--type` values combine as include and exclude lists, exclusion first (`T:core/Pipeline/PipeOptions.php:14-15`), so a bench target with `--type=!bench` runs nothing.
- **IDEA engines.** Xdebug through `XDEBUG_MODE=coverage` (`O:coverage/TestoCoverageProgramRunner.kt:141`); PCOV through `pcov.enabled=1` (`PS:coverage/TestoCoverageProgramRunner.kt:149`). The PhpStorm build also adds Xdebug debug flags (map §6); the extension does not.
- **IDEA parsers.** Cobertura: `<source>` + `filename` (`K:coverage/format/CoberturaCoverageParser.kt:12-40`), which breaks on absolute names (`:22`). Clover: `type="cond"` lines with `truecount`/`falsecount` (`K:coverage/format/CloverCoverageParser.kt:17-36`). coverage-xml: `<project source>` plus `href` without `.xml`, missing per-file XML skipped (`K:coverage/format/CoverageXmlParser.kt:16-53`).
- **IDEA merge.** A flag report beats a `testo.php` one per format; files older than the run start are ignored (`K:coverage/TestoCoverageAutoApply.kt:17-26,35-38`). Branch data is approximate (`K:coverage/TestoCoverageProjectData.kt:13-17`).
- **IDEA per test.** Names without `::` are dropped (`K:coverage/format/CoverageModel.kt:21-28`). The lens sits on methods and functions and counts the tests of the declaration's lines; a click lists «Run all N tests», then each test (`K:ui/TestoCoverageByTestCodeVisionProvider.kt:54,73-74`; `K:coverage/perTest/TestoCoveringTests.kt:14-23`).

## Acceptance criteria

Every setting is read from the process's workspace folder.

### Profile and command

1. When the extension activates, it shall register a test run profile «Coverage» of kind `Coverage` that accepts every item the Run profile accepts.
2. When the user runs items with coverage, the extension shall start each Testo process with the Run profile's arguments plus one flag per format in `testo.coverage.formats`: `--coverage-cobertura=<p>/cobertura.xml`, `--coverage-clover=<p>/clover.xml`, `--coverage-xml=<p>/coverage-xml`, where `<p>` is the process's folder `<run folder>/p<N>` (`S5:` criteria 1, 5); with an empty list, a bare `--coverage`.
3. When `testo.coverage.level` is `line`, `branch` or `path`, the extension shall add `--coverage-level=<level>` after the report flags; when `auto`, `--coverage-level=branch` only if the engine is `xdebug` or `turbocov` and the formats include `cobertura` or `clover` (`S16:` 3). If the Testo version is older than 0.10.41 or unknown (`S5:` Q4), it shall add no `--coverage-level`.
4. When the extension starts a coverage process, it shall add the strings of `testo.coverage.options` after the level, leaving out `--type=!bench` when the process targets a bench item: a `@bench` child, an `:i:N@bench` child, or a method or function whose only kind is bench (S2 criteria 5, 9).
5. When `testo.coverage.engine` is `xdebug`, the extension shall set `XDEBUG_MODE=coverage`; when `pcov`, add `-dpcov.enabled=1` before the Testo script; when `none`, neither.
6. When the extension starts a coverage process, it shall add no Xdebug debug argument or variable (`xdebug.mode=debug`, `XDEBUG_SESSION`, `start_with_request`).

### Reading and showing

7. When the last process of a coverage run exits, the extension shall read each process's flag reports and its announced reports of criterion 18 that exist and were modified at or after the run start floored to the whole second (`S5:` criterion 7; for coverage-xml, `<dir>/index.xml`), and add coverage only after all of them are parsed.
8. When the extension reads a Cobertura report, it shall take each `<class>`'s own `<lines><line>` (`number`, `hits`) and, for `branch="true"` lines, `b` branches and `a` covered from `condition-coverage="… (a/b)"`; the file is `filename` when absolute, else `<source>/<filename>`, a relative `<source>` resolved against the process's working directory.
9. When the extension reads a Clover report, it shall take each `<file name>`, each `<line num>` as executed when `count` ≥ 1, and for `type="cond"` lines `truecount` covered branches of `truecount + falsecount`, executed when `truecount` ≥ 1.
10. When the extension reads a coverage-xml report, it shall take each `<file href>` of `index.xml` as `<project source>/<href without .xml>`, each `<line nr>` of its per-file XML as executed, each `<covered by>` as a covering test of that line, and the file's `<totals><lines total>`; it shall skip an entry whose per-file XML or source file does not exist.
11. When the extension compares or shows report paths, it shall compare them after `normalizePath` and build URIs with `Uri.file`.
12. If a source file lies outside the process's workspace folder or under `<process working directory>/vendor/`, then the extension shall add no coverage for it.
13. When several reports describe one source file, the extension shall merge them: the union of lines; a line executed when any report says so; branch counts from the report with the larger branch total, then the larger covered count; the larger `<totals>`; the union of covering tests.
14. When the reports are merged, the extension shall add one `FileCoverage` per source file before the run ends, with the statement count from the merged lines, or from `<totals>` for a file that only coverage-xml lists, and a branch count when a line has branches.
15. When VS Code asks for a file's detailed coverage, the extension shall return one `StatementCoverage` per merged line with as many `BranchCoverage` entries as the line's branch total, the covered number of them executed.

### Per test

16. When a merged file has covering tests, the extension shall set its `includesTests` to the items of the process's workspace folder: `Class::method` to the method item of `\Class` (the method, not a kind child of it), a name with no `::` to the function item of that FQN; a name with no item is left out.
17. When VS Code asks for a file's coverage from one test, the extension shall return one executed `StatementCoverage` per line that test covers, and no other line.
18. When a process announces a coverage report through `testoReport` in format `clover`, `cobertura` or `coverage-xml` for which it has no flag report, the extension shall read that report too (Q1).

### CodeLens

19. While a file has per-test data from the coverage run that ended last among those that reported it, that run is not disposed, and the file is unchanged since that run, the extension shall show above each method and free function declaration whose lines are covered by a test item «1 covering test» or «N covering tests»; a later coverage run replaces the per-test data only of the files it reports.
20. When the user clicks the lens, the extension shall show a pick list whose first entry «Run all N tests» runs those items with the Coverage profile, followed by one entry per test that opens its declaration.

### Failures, settings, memory

21. If, in a coverage run that was not cancelled, every process of a workspace folder started and ran Testo, the folder had a report flag, and no report of it was written, then the extension shall warn «No coverage was collected for <folder>. Testo needs Xdebug with XDEBUG_MODE=coverage, PCOV, or turbocov.»
22. If the engine is `xdebug`, the run targeted an item that is not a bench item, and every report of the run has no executed line, then the extension shall warn «Testo's coverage reports have no executed lines. If PCOV is loaded, Testo uses it even when pcov.enabled is off.»
23. If a report cannot be parsed, then the extension shall write its path and the parse error to the run output, skip it, and use the others.
24. If the user cancels a coverage run, including while its reports are parsed, then the extension shall add no coverage for it.
25. When a `testo.coverage.*` setting holds a value outside its type, the extension shall use its default: `formats` `["cobertura", "coverage-xml"]`, `level` `auto`, `engine` `xdebug`, `options` `["--type=!bench"]`; from a list it shall drop the entries that are not valid, and use the default if a non-empty list keeps none.
26. When VS Code disposes a coverage run (`TestRun.onDidDispose`, `API:18543`), the extension shall drop that run's coverage and per-test data.
27. When the user starts a coverage run with engine `xdebug` or `pcov`, the extension shall first list PHP's modules (`<php> -m`) in each folder's working directory; if the list lacks the engine's extension, or PHP does not start, it shall start no process for that folder and show «Cannot collect coverage: <Xdebug|PCOV> is not loaded in <php>.» or the start error; any other failure of the probe shall only add a warning to the run output (Q3).

## Changes

| Module | Change |
|---|---|
| `package.json` | Settings `testo.coverage.formats`, `level`, `engine`, `options` (scope `resource`). |
| `src/testo/commandLine.ts` | Coverage arguments and engine environment (criteria 2–6). |
| new `src/coverage/` | No `vscode` import: settings validation, parsers with an injected `exists`, path rules, merge, per-test index, the reports to read, the warnings, the module probe's verdict, the lens positions (criteria 4, 7–13, 16, 19, 21–25, 27). |
| `src/vscode/testRunner.ts` | The probe, reading after exit, `addCoverage`, cancel (criteria 7, 14, 24, 27). |
| new `src/vscode/coverage.ts` | The profile, `loadDetailedCoverage`, `loadDetailedCoverageForTest`, dispose (criteria 1, 15, 17, 26). |
| new `src/vscode/coveringTestsLens.ts` | A thin adapter for criteria 19, 20. |
| `test/fixtures/workspace` | A test in `tests/` that calls `sum` of `src/math.php`. |
| new dependency | An XML parser that loads no external DTD or entity: Cobertura's DOCTYPE names a remote `coverage-04.dtd`. |

## Risks

- **Fetching the Cobertura DTD** would reach the network on every run; the parser must not load external DTDs or entities.
- **Large coverage-xml reports** make the run end later: coverage is added only after all parsing (criteria 7, 24).
- **Approximate branches.** The reports give how many branches of a line were taken, not which.
- **A file only coverage-xml lists** shows its true percentage from `<totals>`, but the gutter marks only its executed lines.
- **A `testo.php` report path** is written by each process of a run; the last one wins.
- **Drive-letter case on Windows.** The extension starts Testo with a lower-case drive letter (`V:src/testo/workingDirectory.ts:25`), and Testo's root prefix test is case-sensitive (`C:Report/PhpUnitXmlReport.php:129`; `C:Report/CoberturaReport.php:131`). If the driver reports `D:\…`, every coverage-xml entry becomes a slug and criterion 10 skips it. The Windows stand check settles it.
- **IDEA's PhpStorm build adds Xdebug debug flags** to a coverage run (`P:src/test/testData/baseline/command-coverage.txt:15`); criterion 6 leaves them out on purpose.

## Decisions

Decided by the lead under the person's delegation on 2026-12-23 (#494, note rev 13): every recommended answer, with V6 kept for later.

1. **Read reports that `testo.php` writes on its own?** Recommended: yes, as IDEA does, with the flag report winning per format (criterion 18). Why it matters: a project that configures its reports in `testo.php` and turns the flag formats off would otherwise show no coverage.
2. **Leave the per-report checkboxes of map V6 out of this slice?** Recommended: yes. VS Code ties coverage to the `TestRun` that added it, so leaving a report out means a new run; `testo.coverage.formats` chooses before it. Decided: yes for S6; V6 stays in the map as «later».
3. **Check the engine's PHP extension before the run, as IDEA does** (`O:coverage/TestoCoverageProgramRunner.kt:143-166`)? Recommended: yes (criterion 27). A run without the extension otherwise runs every test and ends with only criterion 21's warning. Why it matters: one PHP start per folder before each coverage run, and criterion 27.

Where the reports go and how long they are kept follows `S5:` Q3 and criterion 5.

## Test plan

| Criteria | Test |
|---|---|
| 2–6 | Unit (`test/unit/commandLine.test.ts`): the cases of IDEA's baseline `P:src/test/testData/baseline/command-coverage.txt:1-14` (default formats, all formats, coverage-xml only, formats off, level line with own options, PCOV) as expected argv and order, with the extension's own paths; plus Testo 0.10.40 and unknown (no level), each kind of bench target, two processes, two workspace folders with different settings. |
| 25 | Unit (`test/unit/coverageSettings.test.ts`): invalid and partly invalid values. |
| 8–10 | Unit (`test/unit/coverage.test.ts`): the parsers on the IDEA fixtures `P:src/test/testData/coverage/` with the expected values of `P:src/test/kotlin/com/github/xepozz/testo/coverage/format/CoverageParserTest.kt`, `exists` always true; a DOCTYPE that must not be fetched; a missing per-file XML. |
| 8, 10–13 | Unit on the path rules and merge with fixtures recorded from real Testo runs with and without `src`, on Windows and Linux: `<source>.</source>`, absolute names, a slug entry, a Clover `\` path, a `vendor/` file, a file outside the folder, a merge of Cobertura with coverage-xml. |
| 14, 15, 17 | Unit on the merged model: a file with branches, a coverage-xml-only file, per-test lines. |
| 16 | Unit on the per-test index with a fake tree: a method, a free function, a method with kind children, an unknown name, a class of another folder; an inherited test after S2.3. |
| 7, 18, 21–24, 26, 27 | Unit (`test/unit/coverageRun.test.ts`) on the run model with fake files: a stale report, an announced report with and without a flag report of its format, two folders of which one wrote nothing, a folder whose Testo was not found, empty formats, zero executed lines with a test and with only benches, a broken report, a cancel during parsing, dispose; probe results «loaded», «missing», «PHP did not start», «unknown». |
| 19, 20 | Unit (`test/unit/coveringTestsLens.test.ts`): lens positions and text, a changed file, a narrow rerun, two runs ending in either order, a disposed run; the pick list. |
| 1, 14 | Stand check on `V:test/fixtures/workspace`, on Windows and Linux, with Xdebug in coverage mode, with and without `src` in `testo.php`: «Run with Coverage» fills the Test Coverage view and the gutter of `src/math.php`; the per-test filter narrows it to the new test that calls `sum`; the lens runs its covering tests. Repeat with PCOV. |

## Task slices (build order)

| # | Slice | Criteria | Needs |
|---|---|---|---|
| S6.1 | Coverage profile, arguments, Cobertura, path rules, merge, file and line coverage, failures, settings, dispose; stand check with Xdebug | 1–8, 11–15, 21–27 | S5.1 (run folders, version) |
| S6.2 | Clover, coverage-xml, per-test coverage, reports announced by `testo.php` | 9, 10, 16–18 | S6.1; S2.3 for inherited tests |
| S6.3 | The «N covering tests» CodeLens | 19, 20 | S6.2 |
