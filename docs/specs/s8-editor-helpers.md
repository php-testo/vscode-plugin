# Spec S8: editor helpers

| | |
|---|---|
| Version | 0.4 |
| Date | 2026-12-24 |
| Status | Approved |
| Approved by | the lead, under the person's delegation, 2026-12-23 (#496, note rev 15); 0.4 (criterion 9) approved by the lead, 2026-12-24 (#507) |
| Item | #496 (parent #490); map `docs/feature-map.md` rows E1, E2, E3, E7, E8, F8, slice S8 |

Prefixes:

| Prefix | Source |
|---|---|
| `K:` | IDEA plugin `github.com/j-plugins/testo-plugin` @ `24f4fb0`, `src/main/kotlin/com/github/xepozz/testo/` |
| `PS:` | the same repo, `src/phpstorm/kotlin/com/github/xepozz/testo/phpstorm/` |
| `OI:`, `OIT:` | the same repo, `src/openide/kotlin/com/github/xepozz/testo/openide/` and `src/openideTest/kotlin/com/github/xepozz/testo/openide/` |
| `PST:` | the same repo, `src/phpstormTest/kotlin/com/github/xepozz/testo/phpstorm/` |
| `R:` | the same repo, `src/main/resources/` |
| `BL:` | the same repo, `src/test/testData/baseline/` |
| `B:` | `R:messages/TestoBundle.properties` |
| `T:` | Testo `github.com/php-testo/testo` @ `87e0b160` |
| `V:` | this extension, `main` @ `5093f25` |
| `S2:` | the approved spec `docs/specs/s2-discovery-selectors.md` v0.2 |

## Goal

Writing Testo tests in VS Code gets the IDEA plugin's helpers: the `testo` files open as PHP, test snippets where a test can go, a new test file or a test for a class, a generated test method, a warning on `#[Group]` names the command line cannot select, a mark on test files, and a free-form Testo run.

## Scope

**In scope:** `testo` as PHP (E8, moved here from S1 by the lead; Q9); completion items `test`, `data`, `bench` (E1); «Testo: New Test…», «Testo: New Test for Class», the code action «Generate Testo Test Method» (E2); `#[Group]` name diagnostics (E3); a test-file badge (E7); «Testo: Run with Arguments…» and a `testo` task type (F8).

**Out of scope, kept for later (not dropped):**
- «Edit template» of Generate (`PS:actions/TestoGenerateMethodActionBase.kt:92-103`), IDEA's suppress actions of the inspection (`BL:group-name-inspection.txt:13`) and the test-to-subject navigation PhpStorm gets from `testFrameworkType` (`src/phpstorm/resources/META-INF/testo-php.xml:29-30` in the same repo): new «later» map rows (Q6).
- The class-kind variants of the IDEA file icon (`K:ui/TestoIconProvider.kt:41-49`): VS Code has one badge per file (map E7).
- E4 tags (S2); E5, E6, E9, E10 (map: not possible or not needed).

## Assumptions

1. **S2.2 reads attribute arguments and `#[Group]` literals** (`S2:` criterion 11, slice S2.2) and decides tests by Testo's rules (`S2:` Q1, decided). S8 builds on it.
2. **A Testo class** (Q7), abstract or not: its name ends in `Test` or `TestBase`; or it carries `#[Test]`, `#[TestInline]` or `#[TestRectorFixtures]`; or one of its own methods is a test or bench by S2.2's method rules (`K:mixin.kt:19,87-94`). **A Testo file** holds a Testo class or a Testo function, or its name without extension follows the name rule (`K:mixin.kt:104-119`). IDEA's config-file case (`:120,131-132`) is left out: a config file holds no test to complete or mark.
3. **Testo does not check group names** (`T:plugin/filter/src/FilterPlugin.php:51-65`): `!` excludes, nothing is trimmed.
4. **`testo run` takes no positional argument** (no `addArgument` in `T:bridge/symfony-console/src`).
5. **The runner marks an item only when Testo reports it**: it never calls `enqueued` (`V:src/vscode/testRunner.ts`; marks at `:235,267`), so a filtered run leaves the other items as they were.

## Current state

- **No snippet, completion, code action, diagnostic, decoration, task or `languages` contribution**, and no composer.json reader, on `V:` (`V:package.json:57-85` contributes only `testo.refresh` and `testo.runPath`). IDEA maps `testo;testo.php;testo.bat` to PHP (`R:META-INF/plugin.xml:20-22`).
- **Discovery** on `V:` reads attribute names, not arguments (`V:src/discovery/findTests.ts:122-131`); the command line base is `run`, the runner options, `--teamcity`, `--config` (`V:src/testo/commandLine.ts:36-44`).
- **IDEA live templates** `test`, `data`, `bench` (`R:liveTemplates/Testo.xml:3-5,23-25,43-45`) apply only directly in a class body of a Testo file, comments included, not in a method or a string (`K:TestoContext.kt:20-25`; `BL:live-template-context.txt:1-9`).
- **IDEA new test**: the template writes the namespace, a `use` of the tested class only when the namespaces differ or the class has none, `use Testo\Test;` and an empty `final class` (`R:fileTemplates/internal/Testo Test.php.ft:1-16`); New Test from class adds one «Testo Test Method» per chosen method (`PS:tests/TestoTestCreateInfo.kt:17-25`; `R:fileTemplates/code/Testo Test Method.php.ft:1-4`). Folder and namespace logic is closed PhpStorm code; OpenIDE takes the namespace from composer PSR-4 (`OIT:TestoGenerateAndNewTestTest.kt:42-57`).
- **IDEA Generate ▸ Test Method** needs a Testo class at the caret and inserts after the class-level comment, field group, constant group, method or `{` that encloses or precedes the caret (a PhpDoc: after the element it documents), else after the last member (`PS:actions/TestoGenerateMethodActionBase.kt:48,105-147`).
- **IDEA `#[Group]` inspection**, any PHP file, warning, no quick fix: no names; else per string literal, on its raw contents, the first of blank, padded, `!`-prefixed, comma; other arguments skipped; `@noinspection` suppresses (`PS:tests/inspections/TestoGroupNameInspection.kt:18-41`; `K:tests/inspections/TestoGroupNameProblems.kt:9-15`; `B:152-156`; `BL:group-name-inspection.txt:10-13`).
- **IDEA test-file icon** for a Testo file under a test root while Testo is configured (`K:ui/TestoIconProvider.kt:21-56`). **Run Anything** `testo run` runs the template configuration and ignores what follows (`K:tests/runAnything/TestoRunAnythingProvider.kt:10-26`; `K:tests/actions/TestoRunCommandAction.kt:19-31`).

## Acceptance criteria

### File type (E8)

1. When a file named `testo` opens, even without a `php` shebang, VS Code shall give it the language `php` through `contributes.languages` `filenames: ["testo"]` (map E8; `R:META-INF/plugin.xml:20-22`). `testo.php` is PHP already; `testo.bat` stays a batch file (Q9).

### Completion (E1)

2. When completion is requested in a PHP document, a prefix typed or not, at a position directly in a class body of a Testo file, outside a method, a string or a property value, the extension shall offer the snippet items `test`, `data`, `bench` described «Testo: Create a new test method», «Testo: Create a new data provider», «Testo: Create a new bench method» (`R:liveTemplates/Testo.xml:3-5,23-25,43-45`).
3. When completion is requested anywhere else, including a class body of a file that is not a Testo file, the extension shall offer none of them.
4. When the user accepts one, the extension shall insert IDEA's body with tab stops for the name and the body: `#[Test]` `public function test${1}()` `{ ${2} }`; `public static function ${1}(): iterable` `{ yield ${2}; }`; `#[Bench(callables: [${3}])]` `public function ${1}()` `{ ${2}; }` (Q8).
5. When the file has no `use` of `Testo\Test` (`Testo\Bench`), the accepted item shall add one after the last top-level `use`, else after `namespace …;`, else after `<?php`, if the short name is free, else write `#[\Testo\Test]` (`#[\Testo\Bench]`) (Q1).

### New test and generated method (E2)

6. When the user runs «Testo: New Test…» on a folder and enters a PHP class name, the extension shall append `Test` if the name lacks it, create `<name>.php` from the «Testo Test» template with the namespace of the PSR-4 rule below, and open it; if the file exists it shall show «<file> already exists.» (the extension's own text) and create nothing.
7. **PSR-4 rule:** the composer.json at the workspace folder root; `autoload-dev` first, then `autoload`; the mapping whose folder is the longest prefix of the target folder (the first folder of a list); the namespace is its prefix plus the remaining path; with no mapping, no namespace.
8. When the user runs «Testo: New Test for Class» from the editor (the class at the cursor) or the Explorer (a file's class, picked when several) on a class that is not a Testo class, the extension shall offer its public methods to choose, propose the path of Q2 in an input box, then create the test with the template's `use` rule and one `#[Test] public function test<Method>(): void {}` per chosen method; on a Testo class it shall show «<class> is already a Testo test class.» (the extension's own text; IDEA hides the action, `PS:tests/TestoTestCreateInfo.kt:17`).
9. While the cursor is in a Testo class, the extension shall offer the code action «Generate Testo Test Method» of kind `source.testo.generateTestMethod` (a `Source` kind, as IDEA's Generate menu, so no lightbulb on every line; `index.d.ts:2510`), which inserts with a `SnippetTextEdit` `#[Test]` `public function test${1:Name}(): void` `{` `}` as a snippet, with the `use` rule of criterion 5 (a deliberate improvement over IDEA's bare `#[Test]`, which in a namespaced file resolves to the namespace), at IDEA's anchor of the current-state bullet, indented as the class members; in any other class it shall not be offered.

### `#[Group]` diagnostics (E3)

10. When a PHP document is opened or changed while `testo.diagnostics.groupNames` is true, the extension shall report on each attribute resolving to `\Testo\Filter\Group` with no arguments one warning «#[Group] without names selects nothing» on the attribute name.
11. When such an attribute has string-literal arguments, interpolated ones included, the extension shall report on each literal, quotes included, the first that applies to its raw text between the quotes: «Group name is blank», «Group name has leading or trailing whitespace», «Group name starts with "!" — the command line reads it as an exclusion, so the group cannot be selected with --group», «Group name contains a comma — the separator of the run configuration Group field; consider renaming» (`B:153-156`); other arguments shall get none.
12. If a docblock with `@noinspection TestoGroupNameInspection` precedes the declaration or statement holding the attribute, or opens the file, then the extension shall report nothing for it (`BL:group-name-inspection.txt:12`).
13. Each warning shall have source «Testo» and code `TestoGroupNameInspection`; when the document closes or the setting turns false, its warnings shall be removed.

### Test-file badge (E7)

14. While a Testo file lies in the discovery scope of `S2:` (its suite locations) of a workspace folder that has the Testo executable or a Testo config file (IDEA's «Testo is configured», `K:ui/TestoIconProvider.kt:25`), and `testo.decorations.testFiles` is true, the extension shall decorate it in the Explorer with the badge «T» and the tooltip «Testo test file», no colour, not propagated (Q3).
15. When a file becomes or stops being a Testo file, the extension shall fire `onDidChangeFileDecorations` for it.

### Run with arguments (F8)

16. When the user runs «Testo: Run with Arguments…», the extension shall ask for arguments, prefilled with the last ones of the workspace, pick the workspace folder when there are several, drop a leading `testo run` or `run`, and start a Test Explorer run of that folder with the rest added after the base of `V:src/testo/commandLine.ts:36-41`, split at spaces outside single or double quotes (Q4); items Testo does not report keep their state.
17. When tasks are listed, the extension shall provide one task «testo run» of type `testo` with `args` `["run"]` per workspace folder; a `testo` task with `args` (string array) and an optional `folder` (a workspace folder name; else the task's scope) shall run `<testo.php> <testo.executable resolved against that folder> <args>`, plus `--config <testo.config>` when that is set and `args` holds no `--config`, in the folder's working directory (`V:src/testo/workingDirectory.ts:24`) through a `CustomExecution` that shows the output, with no problem matcher (Q5).
18. If the executable does not exist, then the run shall report «Testo is not found at …» as the runner does (`V:src/vscode/testRunner.ts:91`), and the task shall print the same text and end with exit code 1.

### Settings

19. When `testo.diagnostics.groupNames` or `testo.decorations.testFiles` holds a value that is not a boolean, the extension shall use true.

## Changes

| Module | Change |
|---|---|
| `package.json` | `languages` `php` `filenames`; commands of criteria 6, 8, 16 in the Explorer and editor menus; `taskDefinitions` `testo` (`args`, `folder`); settings `testo.diagnostics.groupNames`, `testo.decorations.testFiles` (resource, default true). |
| `src/discovery/` (after S2.2) | The Testo-file and Testo-class rule, string literals with ranges and raw text, class body ranges and anchors, the completion context at an offset with error recovery, `@noinspection` docblocks (criteria 2, 3, 9–12, 14). |
| new `src/discovery/groupNames.ts` | The four problems in IDEA's order (criteria 10–12). |
| new `src/testo/templates.ts` | Snippet and file bodies, the `use` rule, PSR-4 and the Q2 path (criteria 4–8). |
| `src/testo/commandLine.ts` | Free arguments after the base; argument splitting; dropping `testo run` (criteria 16, 17). |
| `src/vscode/testRunner.ts` | A second entry point: run one workspace folder whole with extra arguments (criterion 16); `run` takes only a request today (`V:src/vscode/testRunner.ts:26-28,48-64`). |
| new `src/testo/editorSettings.ts` | No `vscode`: the boolean checks of criterion 19. |
| new `src/vscode/editorHelpers.ts` | Completion, code action, diagnostics, decorations, commands, task provider: a thin adapter. |

## Risks

- **Completion noise.** Three items in every class body of a test file; prefix matching keeps them out of the way.
- **Typed output flags** (`--json`, `--log-json`) change Testo's output and the run shows no results; the arguments are the user's.
- **Group names built from constants** are not checked, as in IDEA (`R:inspectionDescriptions/TestoGroupNameInspection.html:12`).

## Open questions

1. **Add `use Testo\Test;` (`Bench`) with the snippet, or the FQN when the name is taken?** Recommended: yes. IDEA writes the short name without an import, so the attribute resolves to the file's namespace. Why it matters: criterion 5, a change from IDEA.
2. **Where does «New Test for Class» put the test?** Recommended: in the first `autoload-dev` PSR-4 folder, under the class's namespace path relative to its `autoload` prefix (`App\Service\Calc`, `App\` → `src/`, `App\Tests\` → `tests/` gives `tests/Service/CalcTest.php`, namespace `App\Tests\Service`), in an editable input box; without mappings `tests/<Class>Test.php`. PhpStorm's rule is closed code. Why it matters: criterion 8.
3. **The badge: «T», no colour, on by default, only where Testo is present?** Recommended: yes. A colour also tints the file name; a badge is «a very short string» (`index.d.ts:8201`); without the presence check every `tests/*Test.php` of a PHPUnit project gets it. Why it matters: criterion 14.
4. **Run with Arguments through the Test Explorer runner?** Recommended: yes. IDEA runs a test configuration with its console; the runner gives the tree, the panel and the history; raw output stays with the task. Why it matters: criteria 16, 17.
5. **A `testo` task type as the map's F8 says?** Recommended: yes, for users who script Testo. Why it matters: criterion 17 and `taskDefinitions`.
6. **«Edit template», the inspection's suppress actions and test-to-subject navigation as «later» map rows?** Recommended: yes; the map lists none of them. Why it matters: the map, no criterion.
7. **The Testo-file rule of assumption 2: S2's Testo rules plus IDEA's file-name rule?** Recommended: yes. S2's rules alone miss an empty new `CalcTest` and abstract bases, which IDEA counts. Why it matters: criteria 2, 3, 9, 14.
8. **The `bench` snippet: IDEA's bare `#[Bench]`?** `Bench::__construct` requires `$callables` (`T:plugin/bench/Bench.php:77-97`), so the bare attribute fails when Testo builds it. Recommended: insert `#[Bench(callables: [${3}])]` and report the template to the IDEA plugin's owners (map §6). Why it matters: criterion 4.
9. **E8: `testo` only, not `testo.bat`?** Recommended: yes. Testo's `testo.bat` is a batch script (`T:bridge/symfony-console/bin/testo.bat:1`), so mapping it to PHP, as IDEA does, would take its batch highlighting away; `testo.php` is PHP by its extension. Report `testo.bat` to the IDEA plugin's owners (map §6). Why it matters: criterion 1, the lead asked for E8.

## Test plan

| Criteria | Test |
|---|---|
| 1 | Extension test: a fixture file `testo` without a shebang opens with language `php`; `testo.bat` keeps `bat`. |
| 2, 3 | Unit (`test/unit/completionContext.test.ts`), cases from `BL:live-template-context.txt:1-9` (class body true, before the brace false, in a method false, in a comment true, in a string false, `Service.php` false, HTML false), plus typed prefixes `tes` in the body, after a method and before `}`. |
| 4, 5 | Unit: snippet text per item, `bench` with `callables`; `use` placed after the last `use`, after `namespace`, after `<?php`; already present; name taken gives the FQN. |
| 6–8 | Unit (`test/unit/templates.test.ts`): the fixture's composer.json (`Fixture\Tests\` → `tests/`) gives `namespace Fixture\Tests\Unit` for `tests/Unit` (`OIT:TestoGenerateAndNewTestTest.kt:42-57`); longest prefix; list mapping; no mapping; `Test` appended; the Q2 path; `use` only across namespaces; one method per chosen method. Extension test: files created and opened, an existing file refused, a Testo class refused. |
| 9 | Unit, from `OIT:TestoGenerateAndNewTestTest.kt:19,36`: after `adds` and before the last `}`; caret on a blank line between methods inserts after the first; caret after `{` inserts first; a PhpDoc anchor; an abstract base with a test method; not offered in a class that is not a Testo class; the action kind is `source.testo.generateTestMethod`. |
| 10–13, 19 | Unit (`test/unit/groupNames.test.ts`), from `src/test/kotlin/com/github/xepozz/testo/TestoGroupNameProblemsTest.kt:7-31` and `PST:TestoGroupNameInspectionPsiTest.kt:13-58`: clean, blank, padded, `!`, comma, an interpolated string, raw escapes; no names; a constant; another attribute; `@noinspection` on a declaration, a statement, the file. Unit: `editorSettings` with non-boolean values. Extension test: source and code; warnings gone after close and after the setting turns false. |
| 14, 15 | Extension test: a fixture test file and an empty `NewTest.php` have the badge, a source file has none, a workspace without Testo has none; the event fires when a file stops being a Testo file. |
| 16–18 | Unit: argument splitting with quotes; `testo run` dropped; the list after the base. Extension test: the command with a stubbed input box is prefilled with the last arguments, starts a run of the chosen folder only, and leaves unreported items unchanged; the task passes `--config`; the provided task per folder; a `tasks.json` task with `args` and `folder`; a missing executable. |

## Task slices (build order)

| # | Slice | Criteria | Needs |
|---|---|---|---|
| S8.1 | File type; `#[Group]` diagnostics | 1, 10–13, 19 | S2.2; Q9 |
| S8.2 | Testo-file rule, completion items, Generate Testo Test Method | 2–5, 9 | S8.1; Q1, Q7, Q8 |
| S8.3 | New Test, New Test for Class, composer PSR-4 | 6–8 | S8.2; Q2 |
| S8.4 | Test-file badge | 14, 15, 19 | S8.2; Q3 |
| S8.5 | Run with Arguments, `testo` task | 16–18 | Q4, Q5 |
