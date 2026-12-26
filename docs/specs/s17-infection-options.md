# Spec S17: an «Infection Options» section in the Mutations container

| | |
|---|---|
| Version | 0.2 (Q4 as the lead decided it: «Mutation Runs» is expanded by default, criterion 9; 0.1: the draft) |
| Date | 2026-12-26 |
| Status | Approved |
| Approved by | the lead, under the person's delegation, 2026-12-26 (#675): «S17 v0.1 approved with Q1–Q3 as recommended and Q4 changed: the person did not find «Mutation Runs», so the view is shown expanded by default (not collapsed); no other change to it» |
| Item | #675; map `docs/feature-map.md` rows M10, M12 |
| Amends | `S15:` criterion 1 («Mutation Runs» is no longer collapsed by default); reuses `S12:` criteria 19–24 for a second field set |

Prefixes:

| Prefix | Source |
|---|---|
| `P:` | IDEA plugin repo root `github.com/j-plugins/testo-plugin` @ `922ffea`; `K:` is `P:src/main/kotlin/com/github/xepozz/testo/`; `KI:` is `K:infection/`; `B:` is `P:src/main/resources/messages/TestoBundle.properties` |
| `V:` | this extension, `1.x` @ `2e6f4fa` |
| `S9:` `S11:` `S12:` `S14:` `S15:` | `docs/specs/s9-mutation.md`, `s11-run-configurations.md`, `s12-sidebar.md`, `s14-run-presets.md`, `s15-mutation-run-history.md` |

## Goal

The person wants Infection's options in a collapsible section of the Mutations panel, edited there as the Testo options are in the Testo sidebar's Settings view (#675, their words on the item). Today they are only in the S11 form and in presets.

## Scope

**In scope:** a webview view «Infection Options» in the container `testo-mutations`: its fields, writes, folder picker, its link to all options, and its state while a run preset is active. «Mutation Runs» shown expanded by default (Q4).

**Out of scope:** new Infection options; writing `infection.json5` (IDEA never writes it); moving the Mutations container into the Testo sidebar (`S15:` Q2). Any other change to «Mutation Runs»: it already is the list of mutation runs the person asks for (`S15:`; live), but the person did not find it while it was collapsed (Q4).

## Assumptions

1. The Settings view's row renderer and write path (`V:src/vscode/settingsView.ts`, `V:media/settings/`) can serve a second field set; S17 shares them instead of copying them.
2. IDEA's dropdown edits the options of the run shown in the Run window (`KI:TestoMutationCell.kt:446-475`). VS Code has no shown run configuration, so the section edits what the next mutation run of the folder uses: the folder settings, or the active preset.

## Current state (from the code)

- **IDEA's options** are the Mutation cell's dropdown, tooltip «Infection options» (`B:280`): heading «Mutate» with three scopes, «Threads» with `""`, `max`, 1, 2, 4, 8, «Flags» with three toggles, then «Edit Infection Options…», which opens the run configuration (`KI:TestoMutationCell.kt:446-475`; `K:launch/TestoRunSelection.kt:92-97`; `B:284-293`). Labels: scopes «Files this run covers», «Lines changed in git», «Everything infection.json5 names»; threads «From infection.json5», «All cores (max)».
- **IDEA stores** them in the run configuration with the other runner options (`K:launch/TestoRunSelection.kt:42-50`).
- **The extension stores** the same nine values as `testo.infection.*` (`V:src/form/model/fields.ts:154-199`; `S9:`). The S11 form edits them in its Mutation section, with raw values as choice labels. Threads accept empty, `max` or a positive number (`V:src/testo/infection/settings.ts:36-38`).
- **A preset** carries them as `infection_*` (`V:src/testo/runPresets/configuration.ts:53-62`), and a folder's active preset is stored in `testo.activePresets` (`V:src/vscode/runPresets.ts:21`).
- **The Settings view** shows compact rows, writes on change, keeps an invalid value with its reason, follows outside changes and ends with «All options…» (`S12:` 19–24). While a preset is shown, its edits wait for Save (`V:src/form/model/sidebarFields.ts:146-160`; `S14:` 13).
- **The container `testo-mutations`** holds «Mutations» and «Mutation Runs», the second collapsed (`V:package.json:226-238`).

## Acceptance criteria

1. When the extension activates, the container `testo-mutations` shall hold «Infection Options» (`testo.infectionOptions`, webview, `visibility: collapsed`) first, then «Mutations» and «Mutation Runs», each under `testo.enabled` (Q1).
2. While the view is shown, it shall show one compact row per field as `S12:` 19 does, with the S11 form's note as the tooltip, in this order (Q2):
   - «Mutate», a choice labelled «Files this run covers», «Lines changed in git», «Everything infection.json5 names» (`infection.scope`);
   - «Git base», text (`infection.gitDiffBase`);
   - «Threads», a choice «From infection.json5», «All cores (max)», 1, 2, 4, 8, then the folder's value when it is none of them (`infection.threads`);
   - under the heading «Flags», the checkboxes `--only-covering-test-cases`, `--with-uncovered`, `--with-timeouts`.
3. While the workspace has more than one folder, the view shall show a folder picker above the fields, as `S12:` 20.
4. When the user changes a field and leaves it or presses Enter, the extension shall write it to the folder's `testo.infection.*` as `S12:` 21; an empty «Git base» removes the key.
5. If a value is invalid or a write fails, then the field shall keep the typed value, show the reason under it and write nothing (`S12:` 22).
6. When a `testo.infection.*` setting changes outside the view, the view shall show the new value unless that field is being edited (`S12:` 23).
7. When the user clicks «Edit Infection Options…» at the bottom, the extension shall open the S11 form at the folder defaults of the folder shown.
8. While the folder's active preset is not «Default», the fields shall show that preset's values, disabled, under the note «Preset «<name>» is active: its Infection options apply. Edit them in Settings.», and «Edit Infection Options…» shall open the preset's file, as `S14:` 24 does (Q3).
9. When the extension activates, «Mutation Runs» (`testo.mutationRuns`) shall be expanded by default: its contribution has no `visibility: collapsed` (Q4). Nothing else of `S15:` changes.

## Changes

| Area | Change |
|---|---|
| `package.json` | The view first in `testo-mutations`, `visibility: collapsed`; `testo.mutationRuns` loses its `visibility: collapsed` (criterion 9). |
| new `src/form/model/infectionFields.ts` (no `vscode`) | The rows, labels, choices and the preset state (criteria 2, 8). |
| `src/vscode/settingsView.ts`, `media/settings/` | One provider and page for both field sets, or a shared base (assumption 1). |
| new `src/vscode/infectionOptionsView.ts` | The view's registration, folder, writes and preset state (criteria 3–8). |
| `README.md`, `docs/feature-map.md` | The section; map row M12: S17. |

## Risks

- **Height.** A third section in the container. «Infection Options» starts collapsed; «Mutation Runs», now expanded, takes part of the height from «Mutations». VS Code keeps the sizes a user sets.
- **Two views on one folder.** The Settings view and this view write different keys, so neither overwrites the other.

## Open questions

The lead took the recommended answers to Q1–Q3 and changed Q4 on 2026-12-26 (#675).

1. **Where does the section go: a webview view first in the Mutations container; a node at the top of the Mutations tree; or a heading in the Testo sidebar's Settings view?** Recommended: a view first in the Mutations container, collapsed. It is where the person asked, it reuses the Settings view's rows, and the Settings view stays as it is. Why it matters: criterion 1.
2. **Which fields: IDEA's dropdown (Mutate, Threads, three flags) plus Git base; or all nine?** Recommended: the dropdown's six plus Git base, which «Lines changed in git» needs. Mutators, static analysis and additional options are text a user sets once; they stay in the form behind «Edit Infection Options…», as in IDEA. Why it matters: criterion 2 and the view's height.
3. **While a preset is active: show its values read-only; edit the preset with a Save of its own; or edit the folder settings anyway?** Recommended: read-only with the note. The runs use the preset (`S14:` 12), so editing folder values would change nothing, and a second Save for one preset would split its edits across two views. Why it matters: criterion 8 and slice S17.2.
4. **The person's «mutation run history» section: is «Mutation Runs» enough?** Recommended: yes, no change. It is a collapsible list of every kept and running mutation run in the same container (`S15:` 1–8), collapsed by default, which may be why it went unseen. Decided by the lead, 2026-12-26: the person did not find it, so it is shown expanded by default, with no other change (criterion 9). Why it matters: scope.

## Test plan

| Criteria | Test |
|---|---|
| 1, 9 | Unit on the manifest: the views, their order, `visibility`, `when` (update `test/unit/infection/mutationRunsManifest.test.ts`). |
| 2, 8 | Unit on `infectionFields`: rows, labels, a threads value outside the list, the preset state and its note. |
| 3–7 | DOM test of the page (as `test/unit/panel/dom/`) and an extension test on `test/fixtures/workspace`: a change writes the setting, an invalid threads value is kept with its reason, an outside change shows, the link opens the form. |

## Task slices (build order)

| # | Slice | Criteria | Needs |
|---|---|---|---|
| S17.1 | The view, its rows, writes, folder picker and link; «Mutation Runs» expanded | 1–7, 9 | Q1, Q2, Q4 |
| S17.2 | The active preset's read-only state | 8 | S17.1; Q3 |
