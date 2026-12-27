# Spec S16: turbocov as a coverage engine

| | |
|---|---|
| Version | 0.3 (#787: criterion 3 and Q4: `auto` with a Cobertura or Clover report sends `branch` for turbocov too, so turbocov collects branches, the person's decision; amends `S6:` 3; 0.2: from the S16.1 review, the lead's decisions: criterion 3 sends `-dturbocov.branches=1` whether the paths are set or not; criterion 6 passes the driver check with criterion 5's warning while Xdebug is loaded; criterion 2 skips blank entries; new criterion 10 refuses an `@file` entry mixed with other entries; 0.1: the draft) |
| Date | 2026-12-28 |
| Status | Approved |
| Approved by | the lead, under the person's delegation, 2026-12-26 (#674): «S16 v0.1 approved, Q1–Q4 as recommended», then v0.2: the lead's decisions of 2026-12-26 on the S16.1 review (#679, recorded on #674), translated: «`-dturbocov.branches=1` with empty paths: the code stays, reword criterion 3; the setup check with turbocov and Xdebug loaded: a passed row with criterion 5's warning, without «How to install»»; criterion 2's blank entries and criterion 10 settle the review's `turbocovPaths` points the lead sent to #692 (option A there), approved by the lead on 2026-12-26 (#674, note rev 12): «S16 0.2 with criterion 10 (an @file entry mixed with paths refuses the start with a message; a lone @file passed as is; blank entries skipped) approved»; v0.3: the person, 2026-12-28 (#787), their pick on the dashboard: «Yes, auto collects branches for turbocov too», to the question «Should «auto» collect branches for turbocov too, under the same report condition?» |
| Item | #674, #787; map `docs/feature-map.md` row V1 |
| Amends | `S6:` criterion 5 (a third engine), criterion 27 (its probe); `S14:` criterion 6 (a preset may name turbocov; its text names Turbocov, `S14:` 0.6); `S13:` criteria 12 (a) and 13 (a) (with turbocov and Xdebug loaded the driver check passes, criterion 6); `S6:` criterion 3 (`auto` sends `branch` for turbocov too, `S6:` 0.4) |

Prefixes:

| Prefix | Source |
|---|---|
| `P:` | IDEA plugin repo root `github.com/j-plugins/testo-plugin` @ `922ffea`; `K:` is `P:src/main/kotlin/com/github/xepozz/testo/` |
| `CC:` | the `testo/codecov` package 0.2.7 (2026-12-20), as installed in `test/fixtures/workspace/vendor/testo/codecov/` |
| `TD:` | Testo documentation `github.com/php-testo/php-testo.github.io` @ `7b86936`, under `docs/` |
| `V:` | this extension, `1.x` @ `2e6f4fa` |
| `S6:` `S10:` `S13:` `S14:` | `docs/specs/s6-coverage.md`, `s10-docker-path-mapping.md`, `s13-run-modes-and-mutation-setup.md`, `s14-run-presets.md` |

## Goal

The person wants turbocov offered as a coverage engine (#674, their words on the item). turbocov is the fastest of Testo's three coverage drivers: it adds 2–3 times less to a run than PCOV (`TD:plugins/codecov.md:18,42`). The extension offers only Xdebug and PCOV today.

## Scope

**In scope:** the engine value `turbocov`, its PHP options, its probe, its place in the form, the Settings view, profiles and presets, and the message when it collects nothing.

**Out of scope:** forcing Testo's choice of driver. Testo picks turbocov, then PCOV, then Xdebug, whatever the engine setting says (`CC:src/Internal/CoverageActivation.php:300-309`); the engine setting only enables an extension. Installing turbocov.

## Assumptions

1. turbocov shows as `turbocov` in `php -m`: Testo checks `extension_loaded('turbocov')` (`CC:src/Internal/CoverageActivation.php:300`).
2. A relative path in `turbocov.collect_paths` resolves against the PHP process's working directory (`realpath`, `CC:src/Internal/Driver/TurbocovDriver.php:215`), so relative paths work in a container too (`S10:`).
3. turbocov runs on Linux and macOS only (`TD:plugins/codecov.md:18`). The value is still offered on Windows, because the interpreter may run in Docker, WSL or over SSH.

## Current state (from the code)

- **Engines:** `xdebug | pcov | none`, default `xdebug` (`V:src/coverage/settings.ts:8,22,27`; `V:package.json:1778-1793`).
- **PHP options per engine:** `-dpcov.enabled=1` for PCOV, `XDEBUG_MODE=coverage` for Xdebug (`V:src/coverage/arguments.ts:76-83`). `testo.phpOptions` go before them (README settings table).
- **Auto level:** branch only for Xdebug with Cobertura or Clover, as IDEA (`V:src/coverage/arguments.ts:50-59`; `K:launch/TestoCoverageArguments.kt:45-51`).
- **Probe:** `php -m` must list `xdebug` or `pcov` (`V:src/coverage/moduleProbe.ts:17-20,33-46`). The mutation setup check names the engine «PCOV» or else «Xdebug» (`V:src/testo/infection/setupChecks.ts:105`).
- **Form and Settings view:** the choice «Preferred engine» (`V:src/form/model/fields.ts:124-130`) and «Coverage engine» with labels Xdebug, PCOV, None (`V:src/form/model/sidebarFields.ts:79,102,175`).
- **Presets:** `coverageEngine` reads `XDebug` and `PCov` without case; any other name is kept and refused for coverage runs (`V:src/testo/runPresets/fields.ts:115-122`; `S14:` 6).
- **Empty coverage:** «No coverage was collected for <folder>. Testo needs Xdebug with XDEBUG_MODE=coverage, PCOV, or turbocov.» (`V:src/coverage/coverageRun.ts:161`).
- **IDEA has no turbocov** in its code: its engines are `XDEBUG, PCOV, PHPDBG` (`K:launch/TestoRunSelection.kt:110`; `K:launch/TestoSavedConfiguration.kt:175-179`). The Testo guide to the IDE plugin lists «Turbocov» as an engine (`TD:guide/ide-plugin.md:227`).
- **turbocov's needs:** `turbocov.collect_paths`, from `php.ini` or `-d` only, `:`-separated or `@<file>` (`CC:src/Internal/Driver/TurbocovDriver.php:201-220`). Branch blocks need `turbocov.branches=1` at startup (`:91-95`). It cannot collect when Xdebug is loaded next to it (`TD:plugins/codecov.md:57`).

## Acceptance criteria

1. When `testo.coverage.engine` is `turbocov`, the extension shall accept it in settings, `testo.profiles` and the form (`V:src/testo/profiles.ts:62`), labelled «Turbocov».
2. When a coverage or mutation run starts with engine `turbocov` and `testo.coverage.turbocovPaths` has a non-blank entry, the extension shall pass `-dturbocov.collect_paths=<the non-blank entries joined with :>`, or `=@<file>` when the only non-blank entry is `@<file>`, to PHP before the Testo script, and neither `-dpcov.enabled=1` nor `XDEBUG_MODE` (Q1).
3. When a coverage or mutation run starts with engine `turbocov` and level `branch` or `path`, or `auto` while the formats include `cobertura` or `clover` (which `S6:` 3 sends as `branch`), the extension shall pass `-dturbocov.branches=1`, whether `testo.coverage.turbocovPaths` is empty or not; with `line`, or `auto` that sends no level, it shall not (Q4).
4. If `php -m` does not list `turbocov`, then the coverage run shall start no process and show «Cannot collect coverage: turbocov is not loaded in <php>.», as for the other engines.
5. If `php -m` lists both `turbocov` and `xdebug`, then the extension shall warn «turbocov cannot collect while Xdebug is loaded in <php>; Testo falls back to PCOV or Xdebug.» and run (Q2).
6. When the mutation setup check finds `turbocov` loaded with engine `turbocov`, its driver row shall pass and read «Coverage driver: turbocov is loaded in <php>»; if `php -m` also lists `xdebug`, then the row shall still pass, read the warning of criterion 5, and offer no «How to install».
7. If a run with engine `turbocov` wrote no coverage, then the message shall read «No coverage was collected for <folder>. turbocov needs turbocov.collect_paths: set testo.coverage.turbocovPaths or php.ini.»
8. When a preset's `coverageEngine` is `Turbocov` in any case, the extension shall read it as `turbocov`; when it saves `turbocov`, it shall write `Turbocov` (Q3).
9. When the user opens the form, the Coverage section shall hold «turbocov paths», a list for `testo.coverage.turbocovPaths` (default empty), after «Preferred engine».
10. If `testo.coverage.turbocovPaths` holds an entry that starts with `@` and any other non-blank entry, then a coverage or mutation run with engine `turbocov` shall start no process for that folder and show «Cannot collect coverage: testo.coverage.turbocovPaths mixes an @file entry with other entries; turbocov reads either paths or one @file.» (Testo reads either form, never both: `CC:src/Internal/Driver/TurbocovDriver.php:197-210`).

## Changes

| Area | Change |
|---|---|
| `package.json` | `turbocov` in the engine enum with its description; the setting `testo.coverage.turbocovPaths` (string list, default `[]`, `resource`). |
| `src/coverage/settings.ts`, `arguments.ts`, `moduleProbe.ts`, `coverageRun.ts` | The value, the PHP options of criteria 2, 3, the probe of criteria 4, 5, the message of criterion 7. |
| `src/testo/profiles.ts`, `src/testo/infection/setupChecks.ts`, `src/testo/runPresets/fields.ts` | Criteria 1, 6, 8. |
| `src/form/model/fields.ts`, `sidebarFields.ts` | The label, the field, the engine and level notes (criteria 1, 9). |
| `README.md`, `docs/feature-map.md` | The engine, the setting, the requirement «turbocov with `testo/codecov` 0.2.7 or later»; map row V1: S16. |

## Risks

- **An older `testo/codecov`** has no turbocov driver: the run collects nothing and criterion 7 says why. No version gate, as the extension reads only `testo/testo`'s version.
- **Engine `pcov` with turbocov loaded** already runs turbocov: Testo's order, out of scope.

## Open questions

The lead took every recommended answer to Q1–Q4 on 2026-12-26 (#674); the person turned Q4 to yes on 2026-12-28 (#787).

1. **Where does `turbocov.collect_paths` come from: a new setting `testo.coverage.turbocovPaths`, default empty; the same with default `["src"]`; or nothing new (php.ini or `testo.phpOptions`)?** Recommended: the new setting, default empty. Like `-dpcov.enabled=1` it reaches coverage runs only, and an empty default never overrides a `php.ini` value (an extension `-d` comes after `testo.phpOptions`). Why it matters: criteria 2, 7, 9.
2. **Xdebug loaded next to turbocov: warn and run, or refuse?** Recommended: warn. The docs say turbocov cannot collect then, but Testo still collects with PCOV, or with Xdebug in coverage mode. Why it matters: criterion 5.
3. **The preset name for turbocov.** IDEA has none. Recommended: `Turbocov`, the guide's label. IDEA keeps an unknown engine on save and runs Xdebug for it. Why it matters: criterion 8.
4. **On `auto`, does turbocov collect branches with Cobertura or Clover, as Xdebug does?** Decided yes by the person in v0.3 (#787): `auto` treats turbocov as Xdebug. v0.1 recommended no, as IDEA's rule names Xdebug only and turbocov's branches are blocks, more lenient than Xdebug's (`TD:plugins/codecov.md:68`). Why it matters: criterion 3.

## Test plan

| Criteria | Test |
|---|---|
| 1, 9 | Unit on settings, profiles, form fields; manifest test on the enum and the setting. |
| 2, 3, 10 | Unit on `enginePhpArguments` and the coverage process: paths empty, blank, set, a lone `@file`, a mix; each level; `coverageLevel` on `auto` with turbocov, with Cobertura, with Clover, with coverage-xml alone. |
| 4, 5, 6 | Unit on `probeVerdict` and `setupChecks` with `php -m` outputs, turbocov with and without Xdebug. |
| 7 | Unit on the coverage run's warnings per engine. |
| 8 | Unit on the preset field: `Turbocov`, `TURBOCOV`, a round trip. |

## Task slices (build order)

| # | Slice | Criteria | Needs |
|---|---|---|---|
| S16.1 | The engine value, its PHP options, probe, messages, form, profiles and presets | 1–9 | Q1–Q4 |
| S16.2 | From the S16.1 review: blank entries, the `@file` refusal, the driver row with Xdebug loaded | 2, 6, 10 | S16.1 |
| S16.3 | `auto` collects branches with turbocov (#787): the level, the PHP option, the setting's description, `docs/settings.md` and the form note | 3 | S16.1 |
