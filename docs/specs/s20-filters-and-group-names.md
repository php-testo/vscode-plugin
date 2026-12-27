# Spec S20: filters on «Default», known values in the filter fields, group names in `#[Group]`

| | |
|---|---|
| Version | 0.3 (criteria 6–9 cover the run configuration form's Filter section too, the lead's ruling on #694: a Changes row, a test plan row, slice S20.4 and `S11:` 14 in Amends; no criterion text changed; 0.2: the Amends row names `S14:` 22 too, and both amended specs now carry the change: S14 0.7, S11 0.4; no criterion changed) |
| Date | 2026-12-27 |
| Status | Approved |
| Approved by | the lead, under the person's delegation, 2026-12-26 (#694, note rev 8): «S20 v0.1 approved by the lead, 2026-12-26 (covers #694 and #695). Q1: (a) folder keys testo.filter.types/suites/groups/excludeGroups, editable on «Default» in the Settings view, sent only when the whole folder runs. Q2: yes, the S11 form «Folder defaults» gets the same Filter section. Q3: group names from the test tree.» 0.3: the lead, 2026-12-27 (#694): «"while the Suites/Types field is shown" covers every place it is shown, so also the S11 form's Folder defaults Filter section (#699), not only the Settings view.» |
| Item | #694, #695; map `docs/feature-map.md` row E4, slice S20 |
| Amends | `S14:` criteria 22 (choices for Suites and Types) and 23 (Filter fields on «Default»), and Q4; `S11:` criteria 12 (Filter for «Folder defaults», Q2) and 14 (the form's Suite and Type offer the values of criteria 6–7, 0.3) |

Prefixes:

| Prefix | Source |
|---|---|
| `P:` | IDEA plugin repo root `github.com/j-plugins/testo-plugin` @ `922ffea`; `K:` is `P:src/main/kotlin/com/github/xepozz/testo/`; `Kp:` is `P:src/phpstorm/kotlin/com/github/xepozz/testo/phpstorm/` |
| `T:` | Testo 0.10.63 (`aa5911c`), as installed in `test/fixtures/workspace/vendor/testo/testo/` |
| `TD:` | Testo docs `github.com/php-testo/php-testo.github.io` @ `7b86936`, folder `docs/` |
| `V:` | this extension, `1.x` @ `11f99ec`; `W:` the same @ `b489a8e` (rows added in 0.3) |
| `S2:` `S11:` `S14:` | `docs/specs/s2-discovery-selectors.md`, `s11-run-configurations.md`, `s14-run-presets.md` |

## Goal

The person asks (#694, #695, their words on the items) for the Filter fields of the Settings view to offer the values the project already has (suite names from `SuiteConfig`, group names from `#[Group]`, Testo's test types) with free input, asks why the fields say «Filters belong to a preset: Save As… makes one.», and asks for completion of the group names already used inside `#[Group(...)]`.

**Why filters are tied to a preset today:** `S14:` Q4 chose it (`S14:137`): «`S11:` 12 keeps filters to named configurations, and a folder-wide group filter would hide tests from every run.» `S11:` 12 itself gives no reason (`S11:75`). In IDEA the filters live only in a run configuration (`Kp:tests/run/TestoRunnerSettings.kt:12`), but the «Default» of the VS Code view plays IDEA's template configuration (`S11:` Q5), and a template holds filters too. The risk Q4 names is met by applying folder filters only when the whole folder runs, as a preset's are (criterion 3).

## Scope

**In scope:** folder filter settings edited on «Default» and sent on a whole-folder run (criteria 1–5); choices for Suites and Types and the existing ones for Groups (6–9); completion inside `#[Group]` (10–12).

**Out of scope:** a project-wide index of every PHP file (Q3); filters on item runs; choices in IDEA's `.run.xml` files.

## Assumptions

1. The test tree holds the `#[Group]` names of every discovered test of a folder: discovery reads every PHP file of the suite locations (`V:src/vscode/treeWatch.ts:77`; `S2:` assumption 6), and each name is a tag (`V:src/vscode/configForm.ts:291-304`). IDEA reads a file index of all `#[Group]` names (`K:index/TestoGroupsIndex.kt:59-71`).
2. Testo's documented types are `test`, `inline`, `bench`, a leading `!` excludes (`TD:guide/cli-reference.md:183-195`). The enum also has `profile` (`T:core/Core/Value/TestType.php:15-30`), undocumented: left out.
3. IDEA offers group names in Groups and Exclude groups and free input elsewhere (`Kp:tests/run/TestoTestRunConfigurationEditor.kt:38-53`); it has no completion in `#[Group]` (no completion contributor at `922ffea` nor origin `38d3c4d`). Suite and type choices and criteria 10–12 go beyond IDEA, at the person's request.

## Current state (from the code)

- **«Default»:** Filter rows write nowhere (`V:src/form/model/sidebarFields.ts:144-152`) and show `FILTER_HINT` (`:77,133-136`); a disabled row disables its input (`V:media/settings/settings.ts:177-182`).
- **Choices:** only Groups and Exclude groups get them, from the tree (`V:sidebarFields.ts:170-187`; `V:src/extension.ts:178`). A list row takes the choices as a `<datalist>` and adds any typed text on Enter (`V:media/settings/settings.ts:233-250`): free input works.
- **Settings:** no folder key for filters; `types`, `suites`, `groups`, `excludeGroups` exist only inside `testo.profiles` items (`V:package.json:1973-1998`).
- **Runs:** a «Default» run has no profile (`V:src/vscode/runJob.ts:60-62`); a preset's filter goes only to a whole-folder run (`V:src/testo/runPresets/activePreset.ts:63-65`), as `--suite`, `--group`, `--group !x` (`V:src/testo/profileRun.ts:8-14`) and `--type` (`:20-27`).
- **Save As… on «Default»** copies the folder's run fields into the new preset (`V:src/form/model/presetDraft.ts:45-62`), no filters today.
- **Suites:** discovery keeps no suite name (`V:src/discovery/testoConfig.ts:8-12,170-187`); only the lenses read it (`V:src/discovery/runLenses.ts:67`). **Types:** discovery knows `test`, `inline`, `bench` (`V:src/discovery/testoRules.ts:42`) and `rector-fixture` (`V:src/discovery/findTests.ts:52,106`).
- **Group attribute:** `#[Group]` arguments are read as literal names (`V:src/discovery/declarations.ts:238,272`) when the attribute is `\Testo\Filter\Group` (`V:src/discovery/testoRules.ts:6`). The only completion provider gives snippets (`V:src/vscode/editorHelpers.ts:22-25`).

## Acceptance criteria

Filters on «Default» (#694, Q1):

1. While «Default» is shown, the Filter fields shall be enabled and write the folder settings `testo.filter.types`, `testo.filter.suites`, `testo.filter.groups`, `testo.filter.excludeGroups` (lists of strings, scope `resource`); the Filter heading shall read «Applies when the whole folder runs» instead of `FILTER_HINT`.
2. When a whole-folder run of a built-in profile starts with no active preset, the extension shall send the folder filters as a preset's filter is sent (`V:profileRun.ts:8-27`).
3. When a run of test items, files, a lens scope or «Run with Arguments…» starts, the extension shall send no folder filter.
4. While a preset is active, the extension shall send its filter and none of the folder's.
5. When the user runs Save As… on «Default», the new preset shall hold the folder filters.

Choices (#694):

6. While the Suites field is shown, it shall offer the literal names of `new SuiteConfig` (first argument or `name:`) of the folder's Testo config and the files it reaches, in config order, without duplicates.
7. While the Types field is shown, it shall offer `test`, `inline`, `bench`, then each other type of the folder's discovered tests (`rector-fixture`).
8. While a Filter field offers choices, it shall still take any typed text, `!bench` and a name with a comma included (`S14:` 22).
9. When discovery finishes or the config file changes, the choices shall follow within the view's next refresh.

Group names in code (#695):

10. When completion is asked inside a string literal argument of a Testo `#[Group]` (positional or named), the extension shall offer the group names of the folder's test tree, sorted, less the names already in that attribute.
11. When the user accepts one, the extension shall replace the string's content up to the closing quote with it.
12. If the attribute is not `\Testo\Filter\Group`, or the cursor is outside a string literal, then the extension shall offer no group name.

## Changes

| Module | Change |
|---|---|
| `package.json`, `src/vscode/settings.ts` | The four `testo.filter.*` keys, checked where read. |
| `src/form/model/sidebarFields.ts`, `presetDraft.ts` | Criteria 1, 5–8: write target, heading, choices; Save As… copies the filters. |
| `src/testo/runPresets/activePreset.ts`, `src/vscode/runJob.ts` | Criteria 2–4: a folder profile with the filters for a whole-folder run. |
| `src/discovery/testoConfig.ts` | Criterion 6: suite names kept. |
| `src/form/model/fields.ts`, `formModel.ts`, `formView.ts`, `src/vscode/configForm.ts`, `media/form/fields.ts` | Criteria 6–9 in the form's Filter section, for «Folder defaults» and a named configuration alike (one field list, `W:src/form/model/fields.ts:86-110`): Suite and Type offer the values the Settings view offers. Today only Groups and Exclude group offer names (`W:src/form/model/fields.ts:34-35,101,109`), and a list field's `options` is a closed list (`:36-37`; `W:media/form/fields.ts:142`); the values follow discovery as the group names do (`W:src/vscode/configForm.ts:53-55,234-243`). |
| new `src/discovery/groupCompletion.ts`, `src/vscode/editorHelpers.ts` | Criteria 10–12: the string under the cursor and the names to offer (no `vscode`); a completion provider. |

## Risks

- A folder filter left set narrows every Run All of that folder: the heading of criterion 1 and the run's label say so; a test outside the filter is not shown as failed, only not run.
- Group names from the tree miss a group used only outside every suite location (Q3).

## Open questions (decided: all three as recommended, #694 note rev 8)

1. **Filters on «Default» (hard to undo: new settings keys).** (a) Folder keys `testo.filter.*`, sent only on a whole-folder run (criteria 1–5); (b) keep filters preset-only, and make the first filter edit on «Default» create a preset as Save As… does. Recommended: (a); it gives the person editable fields without a file, matches IDEA's template, and keeps item runs whole. Why it matters: criteria 1–5, `S14:` 23.
2. **The S11 form's «Folder defaults» gets the Filter section with the same keys?** Recommended: yes, so the form and the view show one value. Why it matters: amends `S11:` 12; one more test.
3. **Names for criteria 10 and Groups: the test tree, or a scan of every PHP file?** Recommended: the tree (assumption 1); a group outside every suite location runs nothing. Why it matters: a new index is a larger slice.

## Test plan

| Criteria | Test |
|---|---|
| 1, 5–8 | `test/unit/form/sidebarFields.test.ts`, `test/unit/form/presetDraft.test.ts`: write target, heading, choices per field, Save As… values. `test/unit/panel/dom/settings.test.ts`: a typed `!bench` and a comma name are posted. |
| 2–4 | `test/unit/runPresets/activePreset.test.ts`, `test/unit/profileRun.test.ts`: argv of a whole-folder run with folder filters, of an item run (none), with a preset (its own). |
| 6 | `test/unit/testoConfig.test.ts`: names from the root, a required list, a `->suites` module; none for a non-literal. |
| 9 | `test/extension/`: the Suites choices change after the config file is edited. |
| 6–9, form | `test/unit/form/formModel.test.ts`: the view of «Folder defaults» and of a named configuration carries the Suite and Type values. `test/unit/panel/dom/form.test.ts`: both fields offer them, and a typed `!bench` and a value outside them are posted. |
| 10–12 | `test/unit/groupCompletion.test.ts`: positional, named, two names, cursor outside the string, another `Group` class. `test/extension/`: completion in a fixture test file offers a group of another file. |

## Task slices (build order)

1. **S20.1, folder filters** (criteria 1–5, Q1, Q2): settings, view, runs, Save As…, the form. Needs nothing.
2. **S20.2, choices** (criteria 6–9): suite names, types, refresh. Needs S20.1 (the fields enabled on «Default»).
3. **S20.3, group completion** (criteria 10–12). Needs nothing; may run beside S20.1.
4. **S20.4, choices in the form** (criteria 6–9 in the S11 form's Filter section, 0.3). Needs S20.2 on `1.x` (the suite and type values it builds).
