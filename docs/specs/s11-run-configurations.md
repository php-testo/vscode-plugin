# Spec S11: run configurations and their form

| | |
|---|---|
| Version | 0.5 (criterion 14: Suite and Type offer the values of `S20:` 6–7, spec S20 0.3, approved by the lead 2026-12-27 (#694); 0.4: criterion 12: «Folder defaults» shows Filter too, spec S20 Q2, approved 2026-12-26 (#694); 0.3: review round 2: user and workspace profiles together, the form's edits held by the extension, Run from the form cancellable, empty lists apart from inherit, variables merged by name, amendments completed) |
| Date | 2026-12-27 |
| Status | Approved |
| Approved by | the lead, under the person's delegation, 2026-12-23 (#499, note rev 10) |
| Item | #499 (parent #490); map `docs/feature-map.md` row F7, slice S11, §3 Q4 |
| Amends | `S2:` criterion 17 (a profile adds `--suite`, and `--type` per criterion 9); `S3:` criterion 3 (`testo.env`, criterion 3); the «every setting from the folder» preambles of `S5:` and `S6:` (a profile's value wins); `S6:` criterion 4 (criterion 9); `S7:` criteria 2 and 17 (criterion 24); `S9:` criteria 2 and 28 and Q3 (criteria 23, 24) |

Prefixes:

| Prefix | Source |
|---|---|
| `P:` | IDEA plugin repo root `github.com/j-plugins/testo-plugin` @ `24f4fb0`; `B:` is `P:src/main/resources/messages/TestoBundle.properties` |
| `K:` | `P:src/main/kotlin/com/github/xepozz/testo/` |
| `PSR:` | `P:src/phpstorm/kotlin/com/github/xepozz/testo/phpstorm/tests/run/`; `ED:` is `PSR:TestoTestRunConfigurationEditor.kt`, `RS:` is `PSR:TestoRunnerSettings.kt` |
| `BL:` | `P:src/test/testData/baseline/` |
| `T:` | Testo `github.com/php-testo/testo` @ `87e0b160`; `R:` is `T:bridge/symfony-console/src/Command/Run.php` |
| `D:` | Testo docs `github.com/php-testo/php-testo.github.io` @ `552ddbb`; `IC:` is `D:.vitepress/theme/ide/IdeConfig.vue` |
| `V:` | this extension, `main` @ `8583115` |
| `API:` | `@types/vscode` 1.100 `index.d.ts` |
| `S2:` … `S10:` | the specs in `docs/specs/`: S2, S4 as approved; `s3-debug.md` v0.3, `s5-reports.md` v0.4, `s6-coverage.md` v0.3, `s7-run-history.md` v0.5, `s9-mutation.md` v0.3; `s10-docker-path-mapping.md` v0.3 |
| `S20:` | `docs/specs/s20-filters-and-group-names.md` v0.2 |

## Goal

The user keeps named Testo run configurations (a filter by type, suite and group, and their own command line, report, coverage and mutation options), runs any test item with one in any mode, and edits them and the folder defaults in a form like IDEA's run configuration editor, where each field names the CLI flag it produces.

## Scope

**In scope:** the setting `testo.profiles`; VS Code run profiles from it; the filter fields; per-profile values of the run-time settings; the folder settings `testo.env` and `testo.phpOptions`; the form «Testo Run Configurations» with the sections Test runner, Command line, Filter, Reports, Coverage and Mutation; the group picker; Save, Add, Duplicate, Delete, Reload and Run; named profiles in the run history.

**Out of scope, kept for later (not dropped):** Parallel (`ED:55-58`; Testo has no option, `K:launch/TestoCommandLine.kt:33`); a fixed test scope per profile (`IC:166-168`): the scope is the Test Explorer selection; «Include system environment variables» (always included); temporary configurations from the gutter (`IC:140-141`) and «Store as project file» elsewhere than settings (`D:docs/guide/ide-plugin.md:230-232`). Not applicable in VS Code: «Allow multiple instances» (`IC:152`) and Before-launch tasks. Not run options: discovery and the window settings of S3–S8.

## Assumptions

1. **A label is a profile's identity across kinds.** A rerun in another kind looks for a profile of that kind with the same label (`API:18133-18138`); `label`, `isDefault` and `configureHandler` are writable, `kind` is not, `dispose()` deletes (`API:18140-18243`). No API lists a controller's profiles.
2. **Testo's filters:** repeated `--type`, `--suite`, `--group` are OR within a kind, AND across kinds; `!` excludes and wins (`R:24-28,119-138`).
3. **The form is a webview** in plain TypeScript with `@vscode/codicons` and `@vscode-elements/elements`, as the S4 panel (map §3 Q7). It cannot read `TestItem.tags`; the extension posts them.
4. **Writes.** `update` with an explicit target; a resource key reaches a folder only through `getConfiguration('testo', folderUri)`; `get` returns the most specific array, and merges only objects (`API:6715-6730`; `inspect` and `update` `API:6814-6897`).

## Current state

- **One profile.** `createRunProfile('Run', Run, handler, true)`, no `configureHandler` (`V:src/extension.ts:33`). The Explorer's «Run Testo Tests» builds `new TestRunRequest(items)` without a profile and runs it with a `CancellationTokenSource` of its own, the only token the runner watches (`V:src/extension.ts:61-72`; `V:src/vscode/testRunner.ts:26,153`). S3, S6 and S9 add «Debug», «Coverage» and «Mutation» (`S3:` 1, `S6:` 1, `S9:` Q1).
- **Settings.** Seven `testo.*` keys, scope `resource` (`V:package.json:132-185`), read in `V:src/vscode/settings.ts:16-40`; S3, S5, S6, S9 and S10 add `debug.port`, `reports.*`, `coverage.*`, `infection.*`, `commandPrefix`, `pathMappings`. No types, suites, groups, environment or PHP options.
- **The process `--type`.** Each process gets `--type <kind>` from its item (`V:src/testo/commandLine.ts:72-76,103-105`).
- **Groups are known** as test tags (`S2:` criteria 11, 25).
- **IDEA's form.** The PHP block (Test runner: scope, alternative config, runner options; Command line: interpreter, interpreter options, executable, working directory, environment), then Filter, Reports, Coverage, Mutation (`IC:164-274`; `ED:114,152,163,201`); fields and hints `ED:116-261`, defaults `RS:22-106`; the group picker adds «Type a name…» (`B:165`). One configuration runs as Run, Debug, Cover or Mutate (`D:docs/guide/ide-plugin.md:221`). Argument order: runner options, coverage, types, suites, groups, excluded groups, reports, `--config`, scope (`BL:command-run.txt:80,98,128-152`; `BL:command-coverage.txt:2-14`).
- **IDEA validates little:** tag fields drop duplicates (`K:tests/run/TestoTagsField.kt:39-43`); the rest fails at run time (`PSR:TestoRunConfiguration.kt:172-186`).

## Acceptance criteria

«Run-time keys» are `php`, `executable`, `config`, `cwd`, `runnerOptions`, `env`, `phpOptions`, `reports.html`, `reports.junit`, `coverage.*`, `infection.*`, and with S10 `commandPrefix`, `pathMappings`. A profile's value of a run-time key wins over the folder's; for `env` the two objects merge by variable name, the profile's value winning. «The folder's value» is what `get` returns for the folder, objects merged across levels.

### Settings

1. When the extension activates, it shall contribute `testo.profiles` (scope `window`, default `[]`), an array of `{ name, kinds?, types?, suites?, groups?, excludeGroups?, settings? }`: `kinds` lists `run`, `debug`, `coverage`, `mutation` (default all four), the four filter lists are string arrays, `settings` maps run-time keys without `testo.` to values (Q1, Q2).
2. When the extension activates, it shall contribute `testo.env` (object of string to string, default `{}`) and `testo.phpOptions` (string array, default `[]`), scope `resource` (Q3).
3. When a process starts, it shall get the inherited environment, then `testo.env`, then the variables the extension sets itself (`S3:` 3, `S6:` 5), later ones winning, with `XDEBUG_CONFIG` removed in a debug run even when `testo.env` sets it (`S3:` assumption 3); and PHP's arguments `testo.phpOptions`, then the extension's own `-d` arguments (`S3:` 2, `S6:` 5), then the script; under a prefix they take the slot of `S10:` criterion 3, as written.
4. If an entry has no name, a name that ends in « (Mutation)», a name a built-in profile («Run», «Debug», «Coverage», «Mutation») has, a name an earlier entry of the same list has, a name an entry of the workspace list has (for an entry of the user list: the workspace entry wins), an unknown kind, a value of the wrong type, or a `settings` key that is not a run-time key, then the extension shall leave out that entry (or that value, or that key) and show once per settings change the warning «testo.profiles: <name or entry n>: <reason>.»

### Profiles

5. When `testo.profiles` is read, the extension shall take the user list and the workspace list from `inspect()` (`globalValue`, `workspaceValue`) together, not the one `get` returns, and create for each valid entry one test run profile per kind in `kinds`, labelled with its name (`<name> (Mutation)` for `mutation`), of VS Code kind Run, Debug, Coverage and Coverage, not default.
6. When `testo.profiles` changes, the extension shall dispose the profiles of removed entries and of removed kinds, create the new ones, and keep the rest with their new values.
7. When the user runs items with a named profile, the extension shall run them as the built-in profile of the same kind value does, with the profile's run-time keys over the folder's.
8. When a profile has suites, groups or excluded groups, every process shall get `--suite <s>` per suite, `--group <g>` per group and `--group !<g>` per excluded group (a leading `!` kept once), in the argument order runner options, coverage arguments (`S6:` 2–4), `--type`, `--suite`, `--group`, reports (`S5:` 1–2), `--config`, selectors.
9. When a profile has types, a process without a type of its own shall get `--type <t>` per type; a process with its own type `t` shall keep it when the profile allows `t` (no positive type listed or `t` listed, and `!t` not listed), else the extension shall start no such process and write «Skipped <item>: profile <name> leaves out type <t>.» to the run's output and the panel as a notice, as for an item outside the working directory (`V:src/vscode/testRunner.ts:77-81`) (Q6). In a coverage run, `S6:` criterion 4 also leaves out `--type=!bench` when the process gets `--type bench` from the profile.
10. When a profile has an empty filter and no `settings`, its command shall equal the built-in profile's command for the same items.

### The form

11. When the user clicks the gear of a Testo profile or runs «Testo: Edit Run Configurations», the extension shall open or reveal one editor tab «Testo Run Configurations» showing that named profile, or for a built-in one the folder defaults of the active editor's folder, else the first folder (Q4, Q5).
12. While the form is open, its left list shall show «Folder defaults» per workspace folder and each named profile with its source (User or Workspace), and the right side shall show a header (Name, Kinds, and in a multi-root workspace the folder whose values the unset fields show; named profiles only) and the sections Test runner, Command line, Filter, Reports, Coverage and Mutation, in that order. Filter edits a named profile's filter, or, for «Folder defaults», the folder settings `testo.filter.*` (`S20:` Q2; until S20, named profiles only).
13. While the form shows a field, it shall show under it the flag or variable the field produces, with IDEA's hint where IDEA has one (`ED:122-261`).
14. While the form shows Filter, Groups and Excluded groups shall offer the `#[Group]` names that the extension posts from the test tree (`S2:` 11, 25), again after each discovery, plus free text; Suite and Type shall offer the values of `S20:` 6–7 the same way; list fields drop duplicates.
15. While a profile field is unset, a text or list field shall show the value of the folder chosen in the header, greyed, and a boolean field shall show «inherit (on|off)», «on» and «off»; a list field shall offer «inherit» apart from an empty list, which is stored as `[]`; clearing a text field or choosing «inherit» removes the key from `settings` (Q7).
16. When the user saves, the extension shall write folder defaults to that folder through `getConfiguration('testo', folderUri)` (the workspace target in a single-folder workspace), and each profile list back to the target it was read from with `inspect()`, new profiles to the workspace, leaving untouched every key the user did not change; a `testo.env` variable that comes from a wider level shows in the folder's list marked with that level and cannot be removed there.
17. If a field is invalid (an empty or duplicate name, no kind, threads other than empty, `max` or a whole number from 1, an empty variable name), then the form shall mark it, name the reason, and disable Save and Run.
18. When the user adds or duplicates a profile, the form shall name it «Unnamed», «Unnamed 2»… (or «<name> copy»), with all four kinds.
19. When the user presses Run, the extension shall save, wait until criterion 6 has applied the list, then run the shown profile's Run kind (a folder's built-in Run profile) over the workspace's (that folder's) tests through `TestRunRequest` with that profile, cancellable from Test Results (the runner also watches `TestRun.token`, `API:18463`); for a profile without the `run` kind, Run shall be disabled with «<name> has no Run kind.»
20. If a write fails, then the form shall keep the edits and show «Could not save the Testo run configurations: <reason>.»
21. When a setting changes outside the form while it has no edits, the form shall show the new values; with edits, it shall show «Settings changed outside the form» with Reload.
22. When the user closes the form with unsaved edits, the extension shall ask «Save the Testo run configurations?» with Save (only while every field is valid), Don't Save and Cancel; the form's edits shall live in the extension host, posted by the webview as they are made, so Cancel reopens the tab with them (`onDidDispose` fires after the tab is gone, `API:10080-10088`) (Q9).
23. When «Mutation Options…» of the Mutations view is used (`S9:` Q3), the extension shall open the form at the Mutation section of the selected run's named profile when criterion 24 recorded one, else of that run's folder defaults, else of criterion 11's folder; «Mutate» (`S9:` criterion 2) shall use the recorded profile's run-time keys over the folder's.
24. When a run uses a named profile, `run.json` (`S7:` 2) shall record its name besides the profile id, and Repeat Run (`S7:` 17, `S9:` 28) shall use that profile, or the built-in profile of the same kind when the name is gone.

## Changes

| Module | Change |
|---|---|
| `package.json` | `testo.profiles`, `testo.env`, `testo.phpOptions`; «Testo: Edit Run Configurations» (criteria 1, 2, 11). |
| new `src/testo/profiles.ts` | No `vscode` import: validation, effective settings, filter arguments, order, the type rule, the diff of two lists, form validation and names (criteria 3–10, 17, 18). |
| `src/testo/commandLine.ts` | Filter, `testo.phpOptions`, environment (criteria 3, 8–10). |
| `src/vscode/settings.ts` | New keys; `inspect()` sources for profiles and for the level of each `testo.env` variable; folder-scoped writes (criteria 5, 16). |
| new `src/vscode/profiles.ts` | Create, update, dispose; `configureHandler`; Run through `TestRunRequest` (criteria 5, 6, 11, 19). |
| `src/vscode/testRunner.ts` | Also stop on `TestRun.token`; skipped-type notices (criteria 9, 19). |
| new `src/form/` (webview) and `src/vscode/configForm.ts` | The form, its model in the extension host, tag posting, save, reload, close (criteria 11–23). |
| S7 recorder and S9 actions once built | Criteria 23, 24. |

## Risks

- **Renaming a profile** disposes it and creates a new one: VS Code forgets it as a default (Q8).
- **`window` scope:** a folder's `.vscode/settings.json` cannot hold profiles in a multi-root workspace; the `.code-workspace` file does.
- **A type list and the item's own type** can leave a process out (criterion 9); the message names why.
- **The form grows with every spec's run-time settings;** each new key needs a field and a flag note.
- **Closing or reloading the window** disposes the form without a question: unsaved edits are lost (Q9 names the alternative that keeps them).
- **`testo.phpOptions` under a prefix** is passed as written: a host path in it (`-dauto_prepend_file=…`) is not mapped (`S10:` criterion 3).
- **A `testo.env` variable from user or workspace settings** cannot be removed for one folder, only overridden (criterion 16).

## Open questions

1. **The shape `{ name, kinds, types, suites, groups, excludeGroups, settings }`, one entry for every mode?** Recommended: yes: as in IDEA one configuration runs in every mode, and VS Code finds the same label across kinds (assumption 1); `settings` takes run-time keys by the names users know, so later specs add no profile field. Why it matters: a public setting, hard to rename (map §3 Q4); criteria 1, 4–7.
2. **`testo.profiles` scope `window`, applying to every folder, edited where it was read (user or workspace)?** Recommended: yes: a run profile belongs to the controller, not to a folder, and writing user profiles into the workspace would hide the user's list. Both lists apply together (criterion 5), the workspace entry winning on a shared name, so a first workspace profile hides none of the user's. Why it matters: criteria 1, 4, 5, 12, 16.
3. **New folder settings `testo.env` and `testo.phpOptions`?** Recommended: yes: IDEA has «Environment variables» and «Interpreter options» (`IC:180-193`); S10 v0.3 criterion 11 passes every variable into a container through `env`. Why it matters: criteria 2, 3.
4. **The form as an editor tab, opened by the gear of every Testo profile and a command?** Recommended: yes: a tab holds the long form beside the code; IDEA's is a dialog. Why it matters: criteria 11, 12.
5. **The built-in profiles' gear edits the folder defaults?** Recommended: yes: they play the part of IDEA's template configuration. Why it matters: criteria 11, 16.
6. **A profile's types against an item's own type: keep it when allowed, else skip?** Recommended: yes: sending both would OR them (assumption 2) and run tests the item did not select. Why it matters: criterion 9.
7. **Booleans in a profile as «inherit / on / off», lists with «inherit» apart from empty, with the placeholder folder chosen in the header?** Recommended: yes: a checkbox cannot show an inherited value, an empty list has a meaning of its own (`coverage.formats: []` gives a bare `--coverage`, `S6:` 2), and folders may differ. Why it matters: criterion 15.
8. **No stable `id` in a profile: a rename is a new profile?** Recommended: yes: an `id` the user must keep unique adds a field to a public setting for the default choice only. Why it matters: criterion 6 and the first risk.
9. **The form as a webview panel whose edits the extension host holds, asking on close?** Recommended: yes: it is the S4 webview build and an API the extension already uses; a closed tab reopens with its edits. The alternative, a custom editor over a virtual document (`CustomEditorProvider`), gives VS Code's own unsaved dot, save question and hot exit, so closing the window keeps the edits, but needs a document model, backups and a URI scheme of its own. Why it matters: criterion 22 and the risk «Closing or reloading the window».

## Test plan

| Criteria | Test |
|---|---|
| 1, 2, 4, 5 | Unit (`test/unit/profiles.test.ts`): valid entries; missing, duplicate (first kept), built-in and « (Mutation)» names; a name in both the user and the workspace list (workspace kept); profiles from both lists when a workspace list exists; an unknown kind; wrong types; an unknown and a window key in `settings`. |
| 3, 7–10 | Unit (`test/unit/commandLine.test.ts`): `BL:command-run.txt:80,98` (`--group db --group "a b" --group !slow --group !flaky`; `--type bench --suite Unit --suite "My Suite"`) in the extension's order with coverage, reports and `--config`; types `["!bench"]`, `["test"]` against items of type `bench` and `test`, and with `S6:`'s `--type=!bench` (left out for a profile type `bench`); the skip notice; an empty filter equals the built-in command; `testo.env` against `XDEBUG_MODE`, `XDEBUG_CONFIG` in a debug run, a profile's `env` merged by name; `testo.phpOptions` before `-dpcov.enabled=1`; a profile over `coverage.engine`, `infection.threads`. |
| 5, 6 | Unit on the profile diff: add, remove, rename, a kind added and removed, a value change; labels for `mutation`. |
| 13, 15, 17, 18, 22 | Unit on the form model (no DOM): flag notes, placeholders from the chosen folder, three-state booleans, an empty list against «inherit», validation, «Unnamed 2» and «copy» names; the close question without Save while a field is invalid. |
| 11, 12, 14, 16, 19–22 | Extension test (`test/extension/profiles.test.ts`) on `V:test/fixtures/workspace`: a profile from user settings and one from the workspace appear in all four kinds and run with `--group`; a change replaces them; the command opens the form; saving writes each list to its source; Run from the form runs once the profile exists and stops on the run's own cancel; Run disabled for a profile without `run`; a refused write keeps the edits; an outside change with and without edits. |
| 12, 14, 22, 23, 24 | Stand check: sections and order against `IC:164-274`; the picker lists the fixture's groups; closing with edits asks; «Mutation Options…» opens Mutation of the selected run's named profile; Repeat Run of a named run, a mutation run too, keeps its filter. |

## Task slices (build order)

| # | Slice | Criteria | Needs |
|---|---|---|---|
| S11.1 | `testo.profiles` (validating only the run-time keys already built), `testo.env`, `testo.phpOptions`; named profiles in every kind; filter, order, type rule | 1–10 | S1 on `main` |
| S11.2 | The form: list, header, Test runner, Command line, Filter, Reports; notes, placeholders, validation, save, reload, close, Run | 11–22 | S11.1; S2 (tags), S4 (webview build), S5 |
| S11.3 | Coverage and Mutation sections; «Mutation Options…»; named profiles in the history | 23, 24 and the sections of 12 | S11.2; S6, S7, S9; S10 for its two keys |
