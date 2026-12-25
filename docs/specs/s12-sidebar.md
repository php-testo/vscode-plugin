# Spec S12: the Testo sidebar (tests, actions, settings, history) and an output-only bottom panel

| | |
|---|---|
| Version | 0.1 |
| Date | 2026-12-25 |
| Status | Approved |
| Approved by | the lead, under the person's delegation, 2026-12-25 (#592, note rev 6): «S12 v0.1 approved by the lead, 2026-12-25, as written, with the recommended answers to Q1-Q7» |
| Item | #592; map `docs/feature-map.md` rows R4, R6, R9, R10, Y3 |
| Amends | `S4:` criteria 2, 20, 21 and the layout in its Scope (the tree and the summary row move to the sidebar); `S7:` Q1 (the history view moves to the Testo container) |

Prefixes:

| Prefix | Source |
|---|---|
| `P:` | IDEA plugin repo root `github.com/j-plugins/testo-plugin` @ `24f4fb0`; `K:` is `P:src/main/kotlin/com/github/xepozz/testo/`; `PSR:` is `P:src/phpstorm/kotlin/com/github/xepozz/testo/phpstorm/tests/run/` |
| `D:` | Testo docs `github.com/php-testo/php-testo.github.io` @ `552ddbb`; `M:` is `D:.vitepress/theme/ide/` |
| `V:` | this extension, `1.x` @ `506f7dd` (release 1.0.0) |
| `API:` | `@types/vscode` 1.100 `index.d.ts` |
| `VSC:` | `github.com/microsoft/vscode` `main`, read 2026-12-25 (no commit pinned): `paneview.ts`, `viewPane.ts`, `webviewViewPane.ts`, `viewsExtensionPoint.ts`, `menusExtensionPoint.ts` |
| `S4:` `S7:` `S11:` | `docs/specs/s4-testo-panel.md` v0.4, `s7-run-history.md` v0.9, `s11-run-configurations.md` v0.3 |

## Goal

The person tested 1.0.0 and finds the layout awkward (#592, their words on the item). The tall Testo sidebar holds three wide links, and the bottom panel splits the run's tree and its output. IDEA keeps the tree on the left and the output on the right (`D:docs/guide/ide-plugin.md:28`; `M:IdeRun.vue:367,477-479`). In S12 the Testo sidebar gets collapsible sections: compact actions, settings, the run's tree with statuses and a right-click rerun in every mode, and the run history. The bottom panel keeps the output tabs only.

## Scope

**In scope:** the views of the activity-bar container `testo`; a compact toolbar; a sidebar Tests view made from the S4 summary row and tree; a context menu on its nodes; a Settings view with the main folder options; moving «Testo History» into the container; an output-only `testo.panel`; one run model driving both webviews.

**Out of scope:**

| Item | Where it goes |
|---|---|
| Discovered tests before any run (the Test Explorer's tree) | stays in the Testing view; the Tests section shows the latest run, as IDEA's Run tree does |
| Show Passed / Show Ignored (`M:IdeRun.vue:395`) | later, map R5 (S4 Q2) |
| A run-configuration picker in the toolbar (IDEA's main toolbar) | later, new map row F16 |
| Named-profile fields, Filter, Coverage options beyond the engine, Mutation | the S11 form, opened from Settings by «All options…» |
| Rerun Failed from a replay | later, map Y8 |

## Assumptions

1. A view with `"type": "webview"` may sit in an activity-bar container; the `testo` container and the views are this extension's, so `visibility` and `initialSize` apply (`VSC:viewsExtensionPoint.ts`, schema of `visibility` and `initialSize`).
2. A section's body is at least 120 px high unless it is collapsed, and its header is 22 px (`VSC:paneview.ts`, the `Pane` constructor and `DEFAULT_PANE_HEADER_SIZE`; `VSC:viewPane.ts` and `VSC:webviewViewPane.ts` override neither). A section that only holds a row of buttons cannot be compact.
3. `webview/context` is a stable menu (`VSC:menusExtensionPoint.ts`). The rest is **not verified**: that it applies to webview views and not only to webview panels, and that the `data-vscode-context` object of the clicked element (with `webviewSection` and `preventDefaultContextMenuItems`) reaches the command as its argument. Slice S12.2 starts with a stand check. If the check fails, Q1's other answer applies.
4. The built-in commands `testing.runAll` and `workbench.view.testing.focus` are already used (`V:package.json:231`); `testing.reRunFailTests` and `testing.cancelRun` are **not verified** here and are checked on the stand in S12.1.
5. A run-tree node maps to a `TestItem` the way S4's Open does: `itemsToOpen` over its `locationHint` and `testType` (`V:src/testo/resultPlacement.ts:97`; `V:src/panel/panelView.ts:98-109`). A data set reported by a run has its own item (`S4:` criterion 20).

## Current state

- **Testo container.** It holds one view, `testo.actions`, a tree with no items (`V:src/extension.ts:217,284`; `V:package.json:198-204`). Its welcome text draws three full-width buttons: Show Test Explorer, Run All Tests and Refresh Tests (`V:package.json:229-233`).
- **History.** `testo.history` is a tree view in VS Code's Testing container, id `test` (`V:package.json:213-219`; `S7:` Q1). Its title menu has Import and Clear; its items have Replay, Repeat, retention, export and reveal (`V:package.json` `view/item/context`).
- **Bottom panel.** The panel container `testo-panel` holds the webview `testo.panel` (`V:package.json:189-211`). From top to bottom it shows the summary row, the tree and the output (`V:media/panel/panel.ts:55`; `V:media/panel/panel.css:10-14,124-128,231-237`).
- **Title actions on `testo.panel`.** Expand and Collapse; S7's Repeat, Keep, Discard, Lock, Export and Reveal; S9's Mutate, Mutation Runs and Open Mutation Report (`V:package.json` `view/title`, `view == testo.panel`).
- **One session, one sink.** `PanelSession` keeps the run model and the view state (filter, selection, level) in the extension host and posts the state to one `PanelSink` (`V:src/panel/panelSession.ts:8-22,34-38`; `V:src/panel/protocol.ts:12-25`). S7's history lens selects a node through it (`V:src/extension.ts:166-172`).
- **Starting a run from code.** `runWithProfile(profile, items)` runs items with any profile (`V:src/vscode/profileRuns.ts:7-13`). The Run, Debug, Coverage and Mutation profiles exist (`V:src/extension.ts:142-150`), and so do the named profiles (`V:src/vscode/profiles.ts:18`).
- **Settings.** `testo.php` (empty means detected), `testo.executable`, `testo.config`, `testo.cwd`, `testo.runnerOptions`, `testo.phpOptions`, `testo.coverage.engine` and `testo.reports.*` are folder (`resource`) keys. The S11 form edits all of them with flag hints and folder-level writes (`V:src/form/model/fields.ts:41`; `V:src/form/model/drafts.ts:175`). `PhpLocator.binaryOf` resolves the PHP a folder's runs use (`V:src/vscode/phpLocator.ts:15`).
- **IDEA.**
  - The results tree has no Testo context menu of its own. Run, Debug and Coverage come from the platform's run-context group through Testo's producer, which reruns a node with its suite, type and filter (`PSR:TestoRunConfigurationProducer.kt:70-96`; `K:launch/TestoRunContexts.kt:348-368`). Mutation is an executor, so it appears beside them (`K:infection/TestoMutationExecutor.kt:14-31`).
  - A node without a location gets no entries: «`PreferredProducerFind` runs no producer without one, which leaves out a run-level suite» (`PSR:TestoRunConfigurationProducer.kt:67-68`).
  - The toolbar has Rerun ▾ (Run, Debug, Coverage, Mutation), Rerun Failed and Stop (`P:src/main/resources/META-INF/plugin.xml:107-121`; `M:IdeRun.vue:266-269,392-393`). History is a popup (`K:runs/TestoRunHistoryGroup.kt:30-148`).

## Acceptance criteria

«The Tests view» is the new sidebar webview `testo.results`. «The output view» is `testo.panel`. «The session» is the one `PanelSession`.

### Container and toolbar (check c1)

1. When the extension activates, the container `testo` shall hold, in this order: «Settings» (`testo.settings`, webview, `visibility: collapsed`), «Tests» (`testo.results`, webview) and «History» (`testo.history`). Each is shown under `testo.enabled`, and the view `testo.actions` and its welcome text are gone.
2. While the Tests view is shown, its first row shall be one toolbar row of icon buttons with tooltips, at most 26 px high: Run All Tests (`testing.runAll`), Rerun Failed Tests (`testing.reRunFailTests`), Stop (`testing.cancelRun`), Refresh Tests (`testo.refresh`) and Show Test Explorer (`workbench.view.testing.focus`) (Q2, Q3).
3. While no run is in progress, Stop shall be disabled. While the run shown has no failed, error or aborted test, or is a replay, Rerun Failed shall be disabled (the native command reruns the latest live run).

### Tests view (check c3)

4. While the Tests view is shown, it shall show `S4:` criteria 1, 3–6, 8–22 (summary row, counters, verdict, tree, icons, durations, keyboard) as the S4 panel did. When the view is narrower than the summary row, the row shall wrap onto a second line instead of scrolling (Q1).
5. When the user selects a node in the Tests view or clicks a test link in the output view (`S4:` 29), the session shall set the selection once, and both views shall show it: the tree marks and reveals the node, and the output view builds its tabs (`S4:` 23–26).
6. When the user presses a counter, the Tests view shall filter the tree, and the output view shall narrow its tabs (`S4:` 10, 10a). Pressing it again clears both.
7. While the output view is not resolved or not visible, selecting a node shall not reveal it. When the user picks «Show Output» on a node, the extension shall select the node and call `show(true)` on the output view.
8. When the first test of a run starts, the extension shall reveal the output view as `S4:` criterion 2 says, and shall not switch the sidebar to the Testo container (Q6).
9. The title of the Tests view shall carry Expand All and Collapse All (`S4:` 21) and the run actions that `testo.panel` carried (Repeat, Keep, Discard, Lock, Export, Reveal, Mutate, Mutation Runs, Open Mutation Report), under the same context keys. While a replay is shown, the view's description shall read «<label> (replay)» (`S7:` 13).
10. While there is no run to show, the Tests view shall show «No Testo run yet.» and the toolbar.

### Right-click rerun (check c4)

11. When the user right-clicks a node that maps to a `TestItem` (a test, a data set or case, a class, a file or a suite with a location; assumption 5), the menu shall offer: Run, Debug, Run with Coverage and Run with Mutation; then «Run with Configuration…»; then Jump to Source and Show Output. It shall offer none of the browser's own entries (`preventDefaultContextMenuItems`).
12. When the user picks Run, Debug, Run with Coverage or Run with Mutation, the extension shall run that one item with the built-in profile of that kind through `runWithProfile` (`V:src/vscode/profileRuns.ts:7`). The result is the same command line as running the item from the Test Explorer with that profile.
13. When the user picks «Run with Configuration…», the extension shall show a quick pick of the named profiles, one entry per profile and kind, «<name> · Run|Debug|Coverage|Mutation», and run the item with the one picked. If there is no named profile, the quick pick shall show one entry, «Edit Run Configurations…», which opens the S11 form.
14. If a node maps to no `TestItem` (the root, a folder group, a run-level suite, or a test whose file is gone), then its menu shall hold only Show Output, as IDEA offers no run entries there (Q7).
15. When the user picks Jump to Source, the extension shall open the node as `S4:` criterion 20 does.

### History (check c5)

16. When the extension activates, the history view shall be named «History» in the container `testo`, keep every `S7:` criterion, title and item action, and show its welcome text while it has no run (Q5).

### Output view (check c6)

17. While the output view is shown, it shall show only the output bar (tabs, level picker) and the cards (`S4:` 23–38, 40–43). It shall have no summary row, no tree and no Expand or Collapse title actions.
18. While a node is selected, the output view's description shall be the node's name. While nothing is selected, it shall read «whole run».

### Settings (check c2)

19. While the Settings view is shown, it shall show one compact row per field, each with a codicon, a label and a control at most 22 px high, and the flag hint of `S11:` criterion 13 as its tooltip. The fields are, in order (Q4):
    - PHP interpreter (`testo.php`): a combo box with «Detected: <path>» from `PhpLocator`, or «Detected: not found», then the paths already typed in this workspace's folders, then «Browse…»;
    - Interpreter options (`testo.phpOptions`);
    - Testo executable (`testo.executable`);
    - Configuration file (`testo.config`), with «Browse…»;
    - Working directory (`testo.cwd`);
    - Test runner options (`testo.runnerOptions`);
    - Coverage engine (`testo.coverage.engine`: Xdebug or PCOV);
    - HTML report (`testo.reports.html`) and JUnit report (`testo.reports.junit`) as checkboxes.
20. While the workspace has more than one folder, the Settings view shall show a folder picker above the fields. Its first choice is the active editor's folder, else the first folder (`S11:` 11).
21. When the user changes a field and leaves it or presses Enter, the extension shall write the value to the folder as the S11 form writes folder defaults (`S11:` 16). An empty text field shall remove the key. No Save button is needed.
22. If a value is invalid (`S11:` 17) or a write fails, then the field shall keep the typed value, show the reason under it, and write nothing.
23. When a setting changes outside the view, the Settings view shall show the new value, unless that field is being edited.
24. When the user clicks «All options…» at the bottom of the Settings view, the extension shall open the S11 form at the folder defaults of the folder shown.

## Changes

| Area | Change |
|---|---|
| `package.json` | Views of criterion 1; `testo.actions`, its welcome text and its `EmptyView` removed; `testo.history` moved from `test` to `testo`. Title menus of `testo.panel` moved to `testo.results`. `webview/context` entries for criteria 11 and 14 under `webviewId == testo.results` and the keys `testoNodeRunnable`. New commands: `testo.results.run`, `.debug`, `.coverage`, `.mutation`, `.runWithConfiguration`, `.jumpToSource`, `.showOutput`. |
| `src/panel/panelSession.ts` | Several sinks: one state, one view state, posted to each resolved view (criteria 5, 6, 17). |
| new `src/panel/model/nodeTarget.ts` (no `vscode`) | Node kind and `runnable` from the node and the known item ids (criteria 11, 14). |
| `src/panel/protocol.ts`, `media/panel/` | Page modes `tests` (toolbar, summary, tree; `data-vscode-context` on rows) and `output` (output only). The toolbar's enabled states come from the host (criteria 2–4, 10, 17). |
| `src/panel/panelView.ts`, new `src/panel/resultsView.ts` | Two `WebviewViewProvider`s over the session; the output view's description (criterion 18). |
| new `src/form/model/sidebarFields.ts` (no `vscode`), new `src/vscode/settingsView.ts`, `media/settings/` | The Settings view: fields, detected PHP, folder picker, writes through the S11 write code (criteria 19–24). |
| `esbuild.mjs`, `scripts/bundles.mjs` | A browser bundle for `media/settings/`, unless it shares `dist/panel.js`. |
| `README.md`, `docs/feature-map.md` | The new layout; map v0.8 (rows R9, R10, F16 and the S12 line in §4). |

## Risks

- **Two webviews, one run.** Each posts at most every 100 ms (`S4:` risk 1), so a large run costs two renders. A hidden view gets the whole state when it is shown again.
- **The webview context menu (assumption 3)** is the main unknown. If it fails on the stand, the Tests view becomes a native tree view under Q1's other answer. That loses the counters, the ring and the time tooltip of `S4:` 3–14.
- **Users who moved `testo.history`** before: VS Code may keep their own placement over the new container. Not verified; it is checked on the stand.
- **A width of about 250 px** is IDEA's tree width (`M:IdeRun.vue:367`). The summary row wraps (criterion 4), and the counters keep their icons.

## Open questions (decided)

The lead took every recommended answer on 2026-12-25 (#592, note rev 6).

1. **The Tests view: a webview reusing S4's tree and summary, or a native `TreeView`?** Recommended: a webview. It keeps the 8 status icons, the counters, the ring and the time tooltip that are already built and tested (`S4:` 3–22). A native tree gets native looks and menus but drops the counters and the summary. Why it matters: criteria 4–6 and 11, slice S12.1, and it is hard to undo; the team has no software architect, so the lead decides.
2. **The three buttons: a toolbar row at the top of Tests, not a section of their own?** Recommended: yes. A section's body cannot be lower than 120 px (assumption 2), so a section holding only buttons stays tall. Why it matters: criteria 1 and 2.
3. **Should the toolbar add IDEA's Rerun Failed and Stop to the three buttons?** Recommended: yes. They are IDEA's run toolbar (`M:IdeRun.vue:392-393`) and native commands. Why it matters: criteria 2 and 3.
4. **Settings: the eight fields of criterion 19, written on change to the folder, with «All options…» for the rest?** Recommended: yes. They are IDEA's Command line and Test runner blocks (`M:IdeConfig.vue:164-193`), and the rest is in the S11 form. Why it matters: criteria 19–24 and the size of S12.4.
5. **Move «Testo History» into the Testo container instead of the Testing one?** Recommended: move it. A view sits in one container, the person asked for it there, and it changes `S7:` Q1. Why it matters: criterion 16.
6. **Run start: reveal the bottom output (S4 c2) but never switch the sidebar to Testo?** Recommended: yes. Switching the sidebar would take the Explorer away at every run. Why it matters: criterion 8.
7. **No run entries on the root, folder groups and run-level suites?** Recommended: yes, as in IDEA (`PSR:TestoRunConfigurationProducer.kt:67-68`). Rerunning everything is the toolbar's job. Why it matters: criterion 14.

## Test plan

| Criteria | Test |
|---|---|
| 1, 9, 11, 14, 16 | Unit on the manifest (as `test/unit/historyMenus.test.ts`): containers, view order, types and `visibility`; no `testo.actions`; title and `webview/context` entries with their `when`. |
| 5, 6, 7, 18 | Unit on `PanelSession` with two fake sinks: one select or filter reaches both; Show Output reveals; a plain select does not. |
| 11–15 | Unit on `nodeTarget`: a test, a data set, a class and a file are runnable; the root, a folder group, a run-level suite and an unknown file are not. Extension test (`test/extension/sidebar.test.ts`): each command runs the fixture item with its profile (the process's command line), and Jump to Source opens it. |
| 2–4, 10, 17 | Webview DOM tests (happy-dom): the toolbar buttons and their disabled states; `data-vscode-context` on rows; output mode renders no tree or summary; the empty text. |
| 19–24 | Unit on `sidebarFields` (no DOM): field order, hints, the PHP choices, validation; extension test: a change writes the folder value, and an empty field removes it; an outside change shows. |
| 2 and 19 (row heights), 3 (assumptions 3, 4), 4 (wrap), 8, 16 (moved view) | Stand check in the Extension Development Host against `test/fixtures/workspace`: a right-click on a test, a data set and the root; Rerun Failed and Stop; a 250 px sidebar; a run start with the Explorer open. Screenshots are attached to the item. |

## Task slices (build order)

| # | Slice | Criteria | Needs |
|---|---|---|---|
| S12.1 | Stand check of assumptions 3 and 4 first. Then the Tests view with the toolbar, the session with two sinks, the output-only bottom view, and the title actions moved | 1–10, 17, 18 | lead's answers Q1–Q3, Q6 |
| S12.2 | Context menu and its commands | 11–15 | S12.1; Q7 |
| S12.3 | History moved into the container | 16 | Q5; independent of S12.1 apart from criterion 1's order |
| S12.4 | Settings view | 19–24 | S12.1 (the container); Q4 |
