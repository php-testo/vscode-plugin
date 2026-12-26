# Spec S14: run presets in IDEA's `.run.xml` format, chosen and saved in the Settings view

| | |
|---|---|
| Version | 0.7 (criteria 22 and 23 and Q4 follow spec S20, approved 2026-12-26 (#694): filters on «Default» are folder settings; 0.6: criterion 6 names Turbocov, which spec S16 adds; 0.5: slice table: criterion 23's hint, which names Save As…, comes with Save As… in S14.4; 0.4: slice table: S14.3 shows a preset read-only, and criterion 22's add and remove are built there but disabled until S14.4; 0.3: from the S14.1 review: a `<TestoRunnerSettings>` without `options` reads as no runner options, in the current state, the appendix and the test plan; criterion 14 keeps the file's interpreter name and, after Q10, text that reads the same; 0.2: Q1 answered by the person: a chosen preset becomes active; criteria 7, 11 and 12 changed, criterion 12a and Q9 added; 0.1: the draft) |
| Date | 2026-12-27 |
| Status | Approved |
| Approved by | the lead, under the person's delegation, 2026-12-26: Q2–Q8 (#627, note rev 7), then v0.2 with Q9 as recommended: «S14 v0.2 approved by the lead, 2026-12-26, with Q9 as recommended», then v0.3: «S14 v0.3 approved by the lead, 2026-12-26, Q10 as recommended (unchanged values keep their text as the file has it)», then v0.4: the slice table, the lead's decision of 2026-12-26 on #633 (rev 15), then v0.5: the hint of criterion 23 in S14.4, the lead's decision of 2026-12-26 (#627, note rev 20), then v0.6: criterion 6 names Turbocov, the lead's decision of 2026-12-26 on the S16.1 review (#679, recorded on #674). Q1 decided by the person (ask #47): «Пресет становится активным» |
| Item | #627; map `docs/feature-map.md` rows F7, F16, F17, F18 |
| Amends | `S12:` criterion 19 (the quick fields) and its Scope row «Named-profile fields, Filter …» (the filter group comes to the Settings view); `S12:` 12 and 13, `S13:` 6, 8 and 11: «the built-in profile of a kind» runs with the folder's active preset (criterion 12) |

Prefixes:

| Prefix | Source |
|---|---|
| `P:` | IDEA plugin repo root `github.com/j-plugins/testo-plugin` @ `24f4fb0`; `K:` is `P:src/main/kotlin/com/github/xepozz/testo/`; `PS:` is `P:src/phpstorm/kotlin/com/github/xepozz/testo/phpstorm/`; `BL:` is `P:src/test/testData/baseline/` |
| `V:` | this extension, `1.x` @ `5321f08` |
| `S11:` `S12:` `S13:` | the specs in `docs/specs/`: `s11-run-configurations.md` v0.3, `s12-sidebar.md` v0.1, `s13-run-modes-and-mutation-setup.md` v0.1 |
| `S20:` | `docs/specs/s20-filters-and-group-names.md` v0.2 |

## Goal

The person wants the run presets of the IDEA plugin, the `.run.xml` files, in VS Code (#627, their words on the item):
- a dropdown in the Settings view with «Default», which is the settings as they are configured today, and every `.run.xml` found;
- choosing a preset loads it and, as the person decided (Q1), makes it active for its folder;
- buttons that save presets in IDEA's format;
- quick options PHP interpreter, Configuration file, Coverage engine, Coverage level and the whole filter group.

A preset written by PhpStorm runs the same command in VS Code. A preset saved in VS Code opens in PhpStorm.

## Scope

**In scope:**
- reading and writing `.run.xml` files of type `TestoRunConfiguration`;
- presets as test run profiles in every kind, and an active preset per folder that the built-in profiles run with;
- the preset dropdown, the quick fields, Save, Save As… and Delete in the Settings view;
- the setting `testo.phpInterpreters`.

**Out of scope:**

| Item | Where it goes |
|---|---|
| A preset's fixed scope (`scope`, `directory`, `file`, `method`): a preset runs over the Test Explorer selection, as an S11 profile does | later, map F13 |
| `pass_parent_envs="false"`: the process always inherits the environment | later, map F14 |
| `parallel`, `parallelTestingEnabled` | later, map F15 |
| Editing a preset in the S11 form | later, new map row F18 (Q7) |
| Legacy `.idea/runConfigurations/*.xml` and configurations inside `.idea/workspace.xml` | later, map F17 note |

## Assumptions

1. IDEA's `$PROJECT_DIR$` is the workspace folder that holds the preset, as when PhpStorm opens that folder as its project. **Not verified** for a project whose `.idea` sits above the folder.
2. PhpStorm reads a file written as the envelope in the appendix, without `factoryName`, as its own. The local samples of this type carry no `factoryName` (`.idea/workspace.xml` of the Testo repository, not committed). **Not verified**: slice S14.1 ends with a PhpStorm check.
3. «Store as project file» writes `.run/<name>.run.xml` under the project directory. Characters that a file name cannot hold become `_`. **Not verified** in IDEA's source; the extension only has to read any name and write a valid one.

## Current state (from the code)

- **One configuration** of type `TestoRunConfiguration` (`PS:tests/run/TestoRunConfigurationType.kt:23`), display name «Testo» (`P:src/main/resources/messages/TestoBundle.properties:7`). Its body is `<CommandLine>` (interpreter options, working directory, environment, interpreter name) and `<TestoRunnerSettings>` (attributes, options and four lists), shown whole in `BL:persistence.txt:4-34`. PhpStorm writes it with its XML serializer (`PS:tests/run/TestoRunnerSettings.kt:11`), checked against that baseline (`P:src/phpstormTest/kotlin/com/github/xepozz/testo/phpstorm/baseline/PersistenceBaselineTest.kt:91`).
- **Defaults are left out**, and an element equal to its defaults is dropped (`BL:persistence.txt:1-2`; `K:launch/TestoSavedConfiguration.kt:46-47,50-52`). `options` is written whenever it is set (`:69`). A `<TestoRunnerSettings>` without `options` reads as no runner options (`:233`). Only a configuration without the whole element runs `-q -n --teamcity` (`:160,165,209`). The defaults are in `K:launch/TestoRunSelection.kt:32-41`.
- **Round trip:** the OpenIDE build's writer keeps unknown attributes, unknown children and an unknown scope or coverage engine (`K:launch/TestoSavedConfiguration.kt:40-45,66,91,93-108`). Legacy single-value attributes `group`, `exclude_group`, `suite` and `testo_type` read as lists (`:235-238`; `BL:persistence-legacy.txt`). Whether PhpStorm's serializer keeps unknown parts on its own save: not verified.
- **The interpreter** is stored by name (`<option name="interpreterName">`), and nothing is written for the project default (`K:launch/TestoSavedConfiguration.kt:274`). Without an interpreter chosen, a save keeps the name the file holds (`:122-129`). VS Code has a path, `testo.php` (`V:package.json`).
- **Coverage engines** are `XDebug`, `PCov` and `PHPDBG` (`K:launch/TestoSavedConfiguration.kt:175-179`). The extension has `xdebug`, `pcov` and `none` (`V:src/coverage/settings.ts:22`).
- **Named profiles** come only from `testo.profiles` (scope `window`; `V:src/testo/profiles.ts:81`). They become test run profiles in four kinds, none of them default (`V:src/vscode/profiles.ts:18,107`). A profile's values override the folder's (`V:src/vscode/settings.ts:15-18`).
- **The Settings view** shows nine fields (`V:src/form/model/sidebarFields.ts:64-74`) and writes each on change to the folder (`V:src/vscode/settingsView.ts:118-132`). It has no Filter: S11 keeps filters to named profiles (`S11:` 12).
- **XML** is read with `saxes`, already shipped (`V:src/coverage/xml.ts:1,21`). Arguments split with `splitArguments` (`V:src/testo/commandLine.ts:267`).

## Acceptance criteria

### Read presets (check c1)

1. When a workspace folder opens, and when a `*.run.xml` file under it is created, changed or deleted, the extension shall list as presets of that folder every `**/*.run.xml` outside `vendor`, `node_modules` and `files.exclude` that holds a `<configuration type="TestoRunConfiguration">`. Files of other types are skipped without a notice.
2. If such a file is not well-formed XML, then the extension shall leave it out and show one warning per file and content: «Testo: <relative path> is not a run configuration: <reason>».
3. When a preset is read, its values shall be those of the appendix table. An attribute that is absent takes IDEA's default from that table, not the folder's value (Q2). The keys IDEA has no field for (`commandPrefix`, `pathMappings`, `debug.port` …) come from the folder.
4. When a path value starts with `$PROJECT_DIR$` or `$USER_HOME$`, the extension shall replace the macro with the folder's path or the home directory (assumption 1).
5. While a preset names an interpreter, its runs shall use the path that `testo.phpInterpreters` maps that name to for the folder (Q3). If the name has no mapping, then a run with the preset shall stop before it starts, with «Testo: preset «<preset>» uses the PHP interpreter «<name>»; pick its path in the Settings view.» A preset without a name uses the folder's PHP.
6. If a preset's coverage engine is `PHPDBG` or unknown, then its coverage and mutation runs shall stop with «Testo: the coverage engine <engine> of preset «<preset>» is not supported; choose Xdebug, PCOV or Turbocov.» Run and Debug are unaffected.
7. While a folder has presets, the extension shall offer each one as a test run profile in the kinds Run, Debug, Coverage and Mutation. The label is the preset's name; in a multi-root workspace it is «<name> (<folder>)». If a `testo.profiles` entry or another preset already has the label, then the label gets « (<relative path>)». Its run builds the command as `S11:` 8 does from the preset's values and filters. The quick pick «Run with Configuration…» (`S12:` 13) lists these profiles too, so a preset can run without being made active.
8. If a preset's run includes items of another folder, then the extension shall leave those items out and show «Testo: preset «<name>» runs only tests of <folder>; N tests were left out.»

### Choose a preset (check c2)

9. While the Settings view is shown, it shall show a «Preset» dropdown under the folder picker (`S12:` 20) with «Default» first, then the folder's presets by name, each with its relative path as its tooltip.
10. When the user chooses an entry, the view shall show that preset's values in its fields. «Default» shows the folder settings, as `S12:` 19 does today.
11. When the user chooses an entry, it shall become the folder's active entry, kept in `workspaceState` across restarts. When the view is shown again, it shall show the active entry. If the active preset's file is gone, then «Default» shall become active.
12. While a preset is active for a folder, the built-in profiles Run, Debug, Coverage and Mutation shall run that folder's tests with the preset's values (criterion 3, Q1). This covers every start that uses a built-in profile: Run All and the Rerun split (`S13:` 6, 8), Coverage entries (`S13:` 11), the Tests view right-click (`S12:` 12), the Test Explorer and the gutter. The run records the preset's name, so Repeat Run reruns it with the same preset (`S13:` 8). While «Default» is active, they run with the folder settings, as today.
12a. While a preset is active, a built-in run of chosen items (a test, a data set, a class, a file or a directory) shall leave out the preset's filter (types, suites, groups, excluded groups). A run of a whole workspace folder (Run All, or the folder's root item) shall apply the filter (Q9).

### Save presets (check c3)

13. While a preset is shown and a field differs from its file, the view shall mark the preset as edited and enable «Save». While «Default» is shown, an edit shall be written at once, as `S12:` 21 says (Q6).
14. When the user clicks «Save», the extension shall write the preset back to its file in IDEA's format: defaults left out, the order of `BL:persistence.txt`, attributes and children it does not know kept as they were, and paths under the folder written as `$PROJECT_DIR$/…`. A value the user did not change keeps its text as the file has it, such as an explicit default, `FALSE` or an empty `<envs />` (Q10). The interpreter name stays as the file has it, since a picked path goes to `testo.phpInterpreters` (criterion 21).
15. When the user clicks «Save As…», the extension shall ask for a name and write `.run/<name>.run.xml` in the shown folder (Q8). The new preset holds the shown values, including the folder's values when «Default» is shown, and becomes the shown entry. If the name is empty, is a built-in profile name (Run, Debug, Coverage, Mutation), or is already used by a preset of the folder, or if the file exists, then the input box shall show the reason and write nothing.
16. When the user clicks «Delete» on a preset, the extension shall ask «Delete preset «<name>» (<relative path>)?» in a modal dialog. On Yes it shall move the file to the trash and show «Default». «Delete» is disabled while «Default» is shown.
17. If the user chooses another entry, another folder or closes the view while the shown preset is edited, then the extension shall ask «Save changes to «<name>»?» with Save, Discard and Cancel. Cancel keeps the preset shown and edited.
18. If the shown preset's file changes on disk while it is not edited, then the view shall show the new values. While it is edited, the view shall keep the edits and show «The file changed on disk» with «Reload».
19. If a write or a delete fails, then the view shall keep the edits and show the reason, and the file shall stay as it was.

### Quick options (check c4)

20. While the Settings view is shown, its fields shall be, in order (Q5):
    - PHP interpreter;
    - Configuration file;
    - Coverage engine;
    - Coverage level (Auto, Line, Branch, Path);
    - Filter: Types, Suites, Groups, Exclude groups.

    «All options…» stays at the bottom. The «Editor» block of `S13:` 3 sits between the fields and «All options…».
21. While a preset that names an interpreter is shown, the PHP field shall read «<name> → <path>», or «<name> → pick a PHP» when the name is not mapped. Picking a path shall write `testo.phpInterpreters` for the folder, not the file.
22. While a filter field is shown, it shall hold one entry per value with add and remove. It shall not split a value on commas, since a group may hold one (`BL:persistence.txt:23`). Groups and Exclude groups shall offer the `#[Group]` names of the test tree plus free text (`S11:` 14). Suites and Types offer the values of `S20:` criteria 6–8.
23. While «Default» is shown, the Filter fields shall write the folder settings `testo.filter.types`, `testo.filter.suites`, `testo.filter.groups` and `testo.filter.excludeGroups`, and the Filter heading shall read «Applies when the whole folder runs» (`S20:` criterion 1; until S20 they were disabled with the hint «Filters belong to a preset: Save As… makes one.», Q4).
24. When the user clicks «All options…» while a preset is shown, the extension shall open its `.run.xml` file in an editor (Q7). While «Default» is shown, it opens the S11 form as `S12:` 24 says.

## Changes

| Area | Change |
|---|---|
| `package.json` | `testo.phpInterpreters` (object, name → path, scope `resource`); a `**/*.run.xml` watcher by activation. |
| new `src/testo/runPresets/` (no `vscode`) | Read and write a preset over `saxes` (`V:src/coverage/xml.ts`); the appendix mapping; macros; validation of a name and a file name; the edited state (criteria 1–6, 13–15). |
| new `src/vscode/runPresets.ts` | Discovery and the watcher per folder; the test run profiles of criterion 7, kept in step as `NamedProfiles` does (`V:src/vscode/profiles.ts`). |
| `src/vscode/testRunner.ts`, `src/vscode/settings.ts` | A run with a preset: its values over the folder's, the interpreter, the folder check (criteria 3, 5, 6, 8). The built-in profiles read each folder's active preset; the filter applies only to a whole-folder run; the preset's name goes into the run record (criteria 12, 12a). |
| `src/form/model/sidebarFields.ts`, `src/vscode/settingsView.ts`, `media/settings/` | The dropdown, the new field list, list fields, the buttons, the edited state and the dialogs (criteria 9–24). |
| `README.md`, `docs/feature-map.md` | Presets, `testo.phpInterpreters`; map rows F17 and F18 and the S14 line. |

## Risks

- **Writing a file PhpStorm owns.** A field written wrong could break the preset in PhpStorm. Mitigations: the writer keeps everything it does not know (criterion 14); its unit tests compare byte for byte with `BL:persistence.txt`; slice S14.1 ends with a PhpStorm check (assumption 2). The files are in git, so a bad write can be reverted.
- **Machine paths.** `testo.phpInterpreters` holds a path for each machine. Written to the folder, it may end up in a shared `.vscode/settings.json`, as `testo.php` does today.
- **Many files.** A large repository may hold many `*.run.xml`. Only files with the Testo type are read, and discovery runs once per folder plus the watcher.
- **An active preset is easy to forget.** Runs from the Test Explorer, the gutter and the Tests view then differ from the folder settings with no sign there. The dropdown shows the active preset, and the run record names it (criterion 12). Choosing «Default» undoes it.
- **The S12 field list changes**: five fields leave the quick view for «All options…». Users of 1.1.0 find them there.

## Open questions

Q1 was decided by the person (ask #47). The lead took the recommended answers to Q2–Q8, Q9 and Q10 on 2026-12-26 (#627).

1. **Does choosing a preset change what the built-in profiles and the toolbar run?** Decided by the person (ask #47, 2026-12-26): «Пресет становится активным». A chosen preset is active for its folder, and every built-in run of that folder uses it, as the selected configuration does in IDEA (criteria 11, 12). This was against the analyst's recommendation («no»). Why it matters: criteria 7, 11, 12 and the amended `S12:` and `S13:` criteria.
2. **Is a preset complete, with IDEA's defaults for absent fields?** Recommended: yes. Then the same file gives the same command in PhpStorm and VS Code. The folder fills only what IDEA has no field for. Why it matters: criterion 3 and every run with a preset.
3. **The PHP of a preset: a name-to-path map `testo.phpInterpreters`, and no name written for a new preset (the project default)?** Recommended: yes. The file stays the same for PhpStorm users, and each VS Code user maps the name once. Why it matters: criteria 5 and 21.
4. **Filters on «Default»: disabled with a hint, or new folder keys?** Recommended: disabled. `S11:` 12 keeps filters to named configurations, and a folder-wide group filter would hide tests from every run. Why it matters: criterion 23. **Superseded** by `S20:` Q1 (a), the lead, 2026-12-26 (#694): folder keys, sent only when the whole folder runs, which keeps that risk away.
5. **The quick fields are only the person's five groups; Interpreter options, Testo executable, Working directory, Test runner options, HTML and JUnit report move behind «All options…» (amends `S12:` 19)?** Recommended: yes, as the person listed them. Why it matters: criterion 20 and the risk above.
6. **Preset edits wait for Save, and «Default» keeps writing at once?** Recommended: yes. A file in git should not be rewritten on every keystroke, and IDEA applies a configuration on Apply. Why it matters: criteria 13 and 17.
7. **«All options…» on a preset opens the XML file, and the S11 form for presets is later (map F18)?** Recommended: yes. The S11 form writes `testo.profiles` and would need a second store. Why it matters: criterion 24 and the size of the build.
8. **Save As writes `.run/<name>.run.xml` in the shown folder?** Recommended: yes, as IDEA's «Store as project file» does (assumption 3). Why it matters: criterion 15.
9. **While a preset is active, does a run of chosen items (a test, a class, a file, a directory) apply the preset's filter?** Decided by the lead, 2026-12-26: as recommended. The person was warned that the group filter then hits a click on a single test. In IDEA, a gutter or tree run does not use the selected configuration. It makes a configuration of its own from the Testo template, which is IDEA platform behaviour and not in this repository. Testo's setup then sets only the scope and the types (`K:launch/TestoRunContexts.kt:59-125`). It sets groups only for a `#[Group]` context (`:77-84`) and suites only for a `SuiteConfig` context (`:73`). Recommended: no. Apply the preset's values to every run, and its filter only to a run of a whole workspace folder (criterion 12a). This keeps the person's choice for the toolbar and Run All, and a click on a test outside the preset's groups still runs that test rather than nothing. The other answer, the filter on every run, is one line in criterion 12a. Why it matters: criterion 12a and its test.
10. **On Save, does a value the user did not change keep its text as the file has it (an explicit default such as `scope="Directory"`, `FALSE`, an empty `<envs />`), or is it written as IDEA writes it?** Decided by the lead, 2026-12-26: as recommended (raised in the S14.1 review). Recommended: it keeps its text. A save then changes only the lines the user edited, so the diff of a file shared with PhpStorm users shows the edit and nothing else. PhpStorm reads both forms the same, and its own next save writes them its way (`K:launch/TestoSavedConfiguration.kt:50-52`). Why it matters: criterion 14 and its test.

## Test plan

| Criteria | Test |
|---|---|
| 3, 4, 14 | Unit on `runPresets` against `BL:persistence.txt` and `BL:persistence-legacy.txt`, copied with their source line into `test/fixtures/run-presets/`: defaults give `<configuration />`; every field reads as the appendix says and writes back byte for byte; an element without `options` reads as no runner options, and no element as `-q -n --teamcity`; legacy reads as lists; unknown attributes and children survive; an explicit default, `FALSE`, an empty `<envs />` and the interpreter name survive a save that does not change them; macros both ways. |
| 1, 2, 7, 8 | Extension test on `test/fixtures/workspace` with a `.run/` holding a Testo preset, a preset of another type and a broken file: the profile list, the warning, and the command line of a preset run. |
| 5, 6 | Unit on the run check: mapped, unmapped and absent names; `PHPDBG`. |
| 11, 12, 12a | Extension test: a preset made active; Run All of the workspace gets the preset's values and its `--group`; a run of one test gets its values without the filter; the run record holds the preset's name; after «Default», the command equals today's; a deleted preset file falls back to «Default». |
| 9, 10, 13, 15–24 | Webview DOM tests (`test/unit/settings/dom/` in the way of `test/unit/panel/dom/`) and unit tests on the edited state: the dropdown, the field list, disabled filters, list entries with a comma, Save enabled, name refusals, the dialogs. |
| 14, 15 (PhpStorm), assumption 2 | Stand check: a preset saved by the extension opens in PhpStorm with every value; a PhpStorm preset runs the same command in VS Code. |

## Task slices (build order)

| # | Slice | Criteria | Needs |
|---|---|---|---|
| S14.1 | Reader and writer, pure, against the baselines; PhpStorm check of assumption 2 | 3, 4, 14 (format) | Q2 |
| S14.2 | Discovery, watcher, test run profiles, runs with a preset, `testo.phpInterpreters`; the active preset of a folder and the built-in profiles over it (no entry point until S14.3: tests set the active preset in its store) | 1, 2, 5–8, 11, 12, 12a | S14.1; Q1, Q3, Q9 |
| S14.3 | Settings view: dropdown and quick fields; a shown preset is read-only, and the add and remove of criterion 22 are built and tested but disabled; on «Default» the Filter fields are disabled with no hint that names Save As… | 9, 10, 20–22, 24 (22 without enabled add and remove); 23 without its hint | S14.2; Q4, Q5, Q7; #619 (S13.1, the «Editor» block) landed first |
| S14.4 | Save, Save As…, Delete, edited state, dialogs; preset edits turn on the add and remove of criterion 22; the hint of criterion 23 | 13, 15–19, 22 (add and remove enabled), 23 | S14.3; Q6, Q8 |

## Appendix: `.run.xml` field → extension key

Envelope written for a new preset (assumption 2):

```xml
<component name="ProjectRunConfigurationManager">
  <configuration default="false" name="<name>" type="TestoRunConfiguration">
    …body as in BL:persistence.txt:4-34…
    <method v="2" />
  </configuration>
</component>
```

| IDEA field (default) | Extension key |
|---|---|
| `CommandLine@parameters` | `phpOptions`, split with `splitArguments` |
| `CommandLine@workingDirectory` | `cwd` |
| `CommandLine/envs/env` | `env` |
| `PhpTestInterpreterSettings/option[interpreterName]` | `php` through `testo.phpInterpreters` (criterion 5) |
| `configuration_file` with `use_alternative_configuration_file="true"` | `config`; without the flag, none |
| `options` (absent: none; the whole `<TestoRunnerSettings>` absent: `-q -n --teamcity`) | `runnerOptions` |
| `binary` (none: `vendor/bin/testo`) | `executable` |
| `option[coverageEngine]` (`XDebug`; `PCov`; `PHPDBG`) | `coverage.engine` `xdebug`, `pcov`; `PHPDBG` per criterion 6 |
| `coverage_clover` (false), `coverage_cobertura` (true), `coverage_xml` (true) | `coverage.formats` `clover`, `cobertura`, `coverage-xml` |
| `coverage_level` (`auto`), `coverage_options` (`--type=!bench`) | `coverage.level`, `coverage.options` |
| `log_html` (true), `log_junit` (true) | `reports.html`, `reports.junit` |
| `infection_*` | `infection.*` of the same name |
| `testo_types`, `suites`, `groups`, `exclude_groups` | the filter of `S11:` 8 |
| `scope`, `directory`, `file`, `method`, `selected_type`, `command`, `parallel`, `parallelTestingEnabled`, `dataProviderIndex`, `dataSetIndex`, `interpreter_id`, `pass_parent_envs`, unknown | kept for the round trip only |
