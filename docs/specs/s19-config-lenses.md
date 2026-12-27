# Spec S19: run lenses on every Testo config file, and FinderConfig paths as folders

| | |
|---|---|
| Version | 0.3 (Q1 answered by the person as recommended: criteria 5–8 and slice S19.2 approved; no criterion changed; 0.2: from the S19.1 review: a file under the `vendor/` of the folder's working directory never runs as itself, criteria 1–4; 0.1: the draft) |
| Date | 2026-12-27 |
| Status | Approved (criteria 1–4 built as S19.1; criteria 5–8 to build as S19.2) |
| Approved by | the lead, under the person's delegation, 2026-12-26 (#693, note rev 8): «S19 v0.1 part S19.1 (criteria 1-4) approved by the lead, 2026-12-26. Q2: a SuiteConfig in a file with its own ApplicationConfig runs through its own file, as IDEA (one rule with «Run all»)», then v0.2: the lead's decision of 2026-12-26 on the S19.1 review (#698): «vendor/ is skipped»; then v0.3: the person, 2026-12-27, answering Q1 on #693 (build criteria 5–8 here, and open an issue for the same in the IDEA plugin) |
| Item | #693; map `docs/feature-map.md` row F2, slice S2 |
| Amends | `S2:` criteria 30 and 31 (which files get «Run suite» and «Run all», and which `--config` they send) |

Prefixes:

| Prefix | Source |
|---|---|
| `P:` | IDEA plugin repo root `github.com/j-plugins/testo-plugin` @ `922ffea`; `K:` is `P:src/main/kotlin/com/github/xepozz/testo/`; `BL:` is `P:src/test/testData/baseline/` |
| `T:` | Testo 0.10.63 (`aa5911c`), as installed in `test/fixtures/workspace/vendor/testo/testo/` |
| `TD:` | Testo docs `github.com/php-testo/php-testo.github.io` @ `7b86936`, folder `docs/` |
| `V:` | this extension, `1.x` @ `dcbff61` |
| `S2:` `S9:` `S13:` | `docs/specs/s2-discovery-selectors.md`, `s9-mutation.md`, `s13-run-modes-and-mutation-setup.md` |

## Goal

The person asks (#693, their words on the item) for IDEA's run icons by `new ApplicationConfig` (runs Testo with `--config` set to the file that creates it) and by `new SuiteConfig` with a literal name (runs that suite), and for `FinderConfig` arguments understood as folders. Both lenses exist since S2, but only in the root config file and the files it reaches. This spec covers the gap.

## Scope

**In scope:** the lenses in any PHP file of a workspace folder (criteria 1–4); the `--config` each sends; paths in `FinderConfig` and in a `SuiteConfig` `location` list as links, with folder completion and a missing-path warning (criteria 5–8, as Q1 decides).

**Out of scope:** a clickable gutter icon (assumption 3); a run icon by `<?php` (`TD:guide/ide-plugin.md:25`; not found in `K:tests/TestoTestRunLineMarkerProvider.kt:25-75`, already in §6 of the map); a `SuiteConfig` in a file that only a non-root config reaches (Risks).

## Assumptions

1. A file that creates `new ApplicationConfig` is a config Testo can load. Testo fails on a `--config` file that returns anything else: «Configuration file %s must return an instance of ApplicationConfig» (`T:core/Application/Application.php:81-90`). A file that builds one and returns something else is rare; IDEA marks it too.
2. A `SuiteConfig` in a file without `new ApplicationConfig` (`suites.php` returning a list) can only run through a config that requires it. IDEA sends `--config` = that file (`K:launch/TestoRunContexts.kt:68-75`), which Testo refuses by assumption 1.
3. **VS Code limit:** a run icon in the gutter belongs to a test item, and a decoration's gutter icon has no click event (`S9:` assumption 3). A config is not a test item, so the CodeLens stays the VS Code form (`S2:`, map row F2).
4. Q1 is answered as recommended (the person, 2026-12-27). Part 3 is not found in the IDEA plugin at `922ffea` (nor at origin `38d3c4d`): no reference, completion or inspection for `FinderConfig` arguments. Criteria 5–8 are what VS Code can give.
5. A `DocumentLink` whose target is a `command:revealInExplorer` URI reveals a folder; a link to a folder's file URI does not open it. Not verified; S19.2 checks it first and stops on the item if it fails.

## Current state (from the code)

- **IDEA** marks every `new ApplicationConfig` and `new SuiteConfig` in any file (`K:tests/TestoTestRunLineMarkerProvider.kt:42-48`; `BL:gutter.txt:3-6`) and runs it with `configurationFilePath` = that file, plus `suites = [first string argument]` for a suite (`K:launch/TestoRunContexts.kt:62-75`).
- **VS Code, lenses:** `configLenses` returns nothing for a file the folder's config does not reach (`V:src/discovery/runLenses.ts:51-55`); «Run all» only in the root config (`:61,64-65`); «Run suite X» for a literal first argument or `name:` (`:67`), always with the root config (`:68`). The provider passes the folder's reach (`V:src/vscode/runLenses.ts:25-30`), is registered for PHP files behind the `testo.codeLens.run` switch (`V:src/extension.ts:244`; `S13:`).
- **VS Code, argv:** a `suite` or `config` scope replaces the configured config file (`V:src/testo/runScope.ts:64-76`); Docker mapping maps it (`:79-81`).
- **Tests today:** `V:test/unit/runLenses.test.ts:53-82` with `V:test/fixtures/lenses/`: `unreached.php` gets no lens (`:71-73`), `module/testo.php` gets no «Run all» and runs its suite through `module/app.php` (`:75-81`); `V:test/extension/runLenses.test.ts:34-38`.
- **Testo, FinderConfig:** `include` and `exclude` take files or directories, no globs; each path must exist, else «File or directory not found: <path>» (`T:core/Application/Config/FinderConfig.php:26-50`; `TD:intro/configuration.md:69-90`). A `SuiteConfig` `location` list is the short form (`S2:` assumption 6).
- **VS Code, paths:** discovery already resolves these paths: a string literal against the run directory, `__DIR__ . '…'` against the file's directory (`V:src/discovery/testoConfig.ts:168-186,189-211`).
- No `DocumentLinkProvider` in the extension; one completion provider for PHP (`V:src/vscode/editorHelpers.ts:22-25`); diagnostics exist for `#[Group]` (`V:src/vscode/groupNameDiagnostics.ts`).

## Acceptance criteria

Lenses (amend `S2:` 30, 31):

1. When a PHP file in a workspace folder, outside the `vendor/` of the folder's working directory, contains `new ApplicationConfig`, the extension shall show «Run all» above it, sending `--config <that file>`, whether or not the folder's config reaches the file.
2. When such a file also contains `new SuiteConfig` with a literal first argument or `name:` X, the extension shall show «Run suite X» above it, sending `--config <that file> --suite X`.
3. When a file without `new ApplicationConfig`, or one under that `vendor/`, contains such a `new SuiteConfig` and the folder's Testo config reaches it, the extension shall show «Run suite X», sending `--config <the folder's config file> --suite X` (as `S2:` 30 today).
4. If a `new SuiteConfig` has no literal name, or sits in a file without `new ApplicationConfig`, or under that `vendor/`, that the folder's config does not reach, then the extension shall show no lens for it; an `ApplicationConfig` under that `vendor/` gets none either.

Paths (Q1):

5. When a string literal or `__DIR__ . '<literal>'` is an entry of the `include` or `exclude` list of `new FinderConfig` (named or positional), or of the `location` list of `new SuiteConfig`, and the path exists, the extension shall make it a link that opens the file or reveals the folder in the Explorer, resolved as discovery resolves it.
6. When the cursor is inside such a string, the extension shall offer the folders (and, except in `exclude`, the files) under the typed prefix, relative to the run directory, or to the file's directory after `__DIR__ .`.
7. If such a path does not exist, then the extension shall show a warning on the string: «File or directory not found: <resolved path>» (Testo's words), cleared when the path appears.
8. If an entry is not a literal or a `__DIR__ .` concatenation, then the extension shall give it no link, completion or warning.

## Changes

| Module | Change |
|---|---|
| `src/discovery/runLenses.ts` | Criteria 1–4: lenses from the file alone when it creates `ApplicationConfig`; the reach only for a file without one. |
| new `src/discovery/configPaths.ts` | Criteria 5–8: the path entries of a file with their ranges and resolved paths, reusing the rules of `testoConfig.ts`; completion candidates from a directory listing passed in. No `vscode`. |
| new `src/vscode/configPaths.ts` | A `DocumentLinkProvider`, a completion provider and a `DiagnosticCollection` over `configPaths.ts`. |
| `test/fixtures/lenses/`, `test/unit/runLenses.test.ts` | Expected lenses change for `unreached.php` and `module/testo.php`. |

## Risks

- A `SuiteConfig` in a list file required only by a second config (`testo.ci.php`) gets no lens (criterion 4): finding every config that requires a file means reading every config of the folder. Named, not built.
- «Run all» above a non-root config says the same as above the root; the run's label is the file name (`V:src/testo/runScope.ts:37-38`), so the history tells them apart.
- Paths are resolved against the run directory the extension knows (`testo.cwd`); Testo resolves them against `getcwd()`. A run from another directory sees other paths; the warning follows the extension's run directory.

## Open questions (both decided)

1. **What «FinderConfig arguments understood as folders» gives the user.** IDEA has no such feature (assumption 4); the person may see PhpStorm's own path handling. Recommended: links, folder completion and Testo's missing-path warning (criteria 5–8), for `FinderConfig` `include`/`exclude` and the `SuiteConfig` `location` list. Why it matters: criteria 5–8 and slice S19.2 exist only with this answer. Decided: as recommended, by the person (#693, 2026-12-27), who also asked for an issue proposing the same to the IDEA plugin.
2. **A `SuiteConfig` in a file that has its own `ApplicationConfig` but is also required by the root (`module/testo.php`):** its own file (criterion 2, as IDEA) or the root config (as `S2:` 30 today)? Decided: its own file, as IDEA (#693, note rev 8).

## Test plan

| Criteria | Test |
|---|---|
| 1–4 | `test/unit/runLenses.test.ts`: `unreached.php` gets «Run all» and «Run suite Unreached» with its own `--config`; `module/testo.php` gets «Run all» and «Run suite Module» with `module/testo.php`; `suites.php` through `listed.php` (unchanged); a list file nobody requires gets none; a non-literal name gets none. `test/extension/runLenses.test.ts`: a second config `testo.ci.php` in the workspace fixture shows «Run all», and its run's argv carries `--config <testo.ci.php>`. |
| 5–8 | `test/unit/configPaths.test.ts`: entries, ranges and resolved paths for literal, `__DIR__ .`, named and positional arguments, a `location` list; none for a variable; candidates for a prefix; the missing-path message. `test/extension/configPaths.test.ts`: on the workspace fixture's `testo.php`, a link on `tests`, a warning on a missing folder, completion inside the string. |

## Task slices (build order)

1. **S19.1, lenses on every config** (criteria 1–4): `runLenses.ts`, fixtures and both lens tests. Needs nothing.
2. **S19.2, config paths** (criteria 5–8, Q1 decided): the module, the three providers, the tests; assumption 5 is checked first. Needs nothing (S19.1 is on `1.x`).
