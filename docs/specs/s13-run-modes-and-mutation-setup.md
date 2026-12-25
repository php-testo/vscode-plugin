# Spec S13: lens options, run modes for Run All and Rerun, coverage beside mutation, and mutation setup

| | |
|---|---|
| Version | 0.1 |
| Date | 2026-12-26 |
| Status | Approved |
| Approved by | the lead, under the person's delegation, 2026-12-26 (#617, note rev 5): «S13 v0.1 approved by the lead, 2026-12-26, as written, with the recommended answers to Q1-Q7» |
| Item | #617; map `docs/feature-map.md` rows R10, M13, M14, E14 |
| Amends | `S12:` criterion 2 (the Run All button); `S7:` criterion 19 (Repeat Run for a live run too); `S9:` criterion 2 (where «Mutate» is offered) and the readiness notices of criterion 3 |

Prefixes:

| Prefix | Source |
|---|---|
| `P:` | IDEA plugin repo root `github.com/j-plugins/testo-plugin` @ `24f4fb0`; `K:` is `P:src/main/kotlin/com/github/xepozz/testo/`; `B:` is `P:src/main/resources/messages/TestoBundle.properties` |
| `D:` | Testo docs `github.com/php-testo/php-testo.github.io` @ `552ddbb`; `M:` is `D:.vitepress/theme/ide/` |
| `V:` | this extension, `1.x` @ `83a578a` |
| `S7:` `S9:` `S11:` `S12:` | the specs in `docs/specs/`: `s7-run-history.md` v0.9, `s9-mutation.md` v0.4, `s11-run-configurations.md` v0.3, `s12-sidebar.md` v0.1 |

## Goal

The person checked 1.0.0 and the S12 sidebar (#617, their words on the item) and asked five things:
- where the editor hints are set;
- Run All in every mode;
- a rerun of the run that is shown;
- Coverage wherever Mutation is offered;
- a mutation start they can understand: they could not start one.

S13 answers each from the code and builds what is missing.

## Answers from the code

1. **«Inlay» are three CodeLens providers, and none of them has a setting.** They are «Run group …», «Run suite …» and «Run all» above `#[Group]` and `SuiteConfig` (`V:src/vscode/runLenses.ts:20-34`); «Show history» above each test with a recorded run (`V:src/vscode/historyLens.ts:59-61`; `V:src/testo/historyIndex.ts:8`); and «N covering tests» above covered code (`V:src/vscode/coveringTestsLens.ts:37-48`; `V:src/coverage/coveringLens.ts:40-41`). They are registered at `V:src/extension.ts:216`, `V:src/vscode/historyLens.ts:52` and `V:src/vscode/coveringTestsLens.ts:78`. Only VS Code's `editor.codeLens` hides them, and it hides every lens. IDEA names its two as Code Vision groups in Settings › Editor › Inlay Hints (`P:src/main/resources/META-INF/plugin.xml:37-45`; `B:93-94`).
2. **Run All has one mode.** The toolbar button runs `testing.runAll` (`V:media/panel/toolbar.ts:7`), and the webview may run only the five toolbar commands (`V:src/panel/protocol.ts:13-19`). IDEA's rerun split offers Run, Debug, Coverage and Mutation (`P:src/main/resources/META-INF/plugin.xml:118-121`; `M:IdeRun.vue:266-269`).
3. **A rerun of the shown run exists but is hidden for a live run.** «Repeat Run» (`testo.history.repeat`) repeats the shown run when given no row (`V:src/vscode/history.ts:145-148,180-213`). The Tests view title offers it only under `testo.panel.replay` (`V:package.json` `view/title`; `S7:` 19).
4. **Mutation sits beside a run without Coverage in three menus.** The Explorer menu has «Run Testo Tests» and «Mutate This File/Folder» (`V:package.json:815-824`). A history row has «Repeat Run» and «Mutate» (`V:package.json:1100-1104`). The Tests view title has Repeat and «Mutate» (`V:package.json:679-683`). The editor title run menu has Run and Debug only (`editor/title/run`). The Tests view's right-click already has all four kinds (`S12:` 11). In the Test Explorer, Mutation is a Coverage-kind profile that is not the default (`V:src/vscode/coverage.ts:260-265`).
5. **What a mutation start needs, and where it fails.**
   - The code checks four things, in order:
     - a coverage driver: `php -m` before a coverage run (`V:src/vscode/coverage.ts:162-188`);
     - a finished, passed run with `coverage-xml` and `junit.xml` (`V:src/testo/infection/readiness.ts:19-37`);
     - the working directory;
     - the Infection binary in five places (`:52-71`).
   - Three things are not checked: the adapter `testo/bridge-infection`, an Infection config file and the Testo version. A missing one shows only as «Infection exited with code N before mutating anything.» (`V:src/testo/infection/model.ts:221-223`).
   - The readiness hints are information toasts (`V:src/testo/infection/mutationStart.ts:37-42`).
   - The Mutation profile ends silently when its coverage run started no process (`V:src/vscode/mutation/mutationStarter.ts:52-56`).
   - «Mutate This File/Folder» just does not appear while `testo.mutate.targets` is empty (`V:src/testo/infection/mutateTarget.ts:56-75`).
   - The Mutations view's welcome says only «No mutation run is shown. Select Mutation Run…» (`V:package.json:240-244`).
   - «Mutate» is offered on Run and Debug runs, which can never be mutated (`V:package.json:1102`).
   - The test fixture has no Infection (`V:test/fixtures/workspace/composer.json:5-7`).
   - The Testo docs list the setup: `composer require --dev infection/infection testo/bridge-infection`, an `infection.json` with `"testFramework": "testo"`, and a coverage driver (`D:docs/bridge/infection.md:19,29-38`).
   - IDEA disables its Mutation button with the reason as its tooltip (`K:infection/TestoMutationCell.kt:207-215`) and has no setup action.

## Scope

**In scope:** three lens settings and their Settings-view rows; a Run All split button; a Rerun split button and Repeat Run for a live run; Rerun in any kind from a history row; Coverage entries where Mutation sits beside a run; a mutation setup check in the Mutations view with fix actions; clearer mutation notices.

**Out of scope:** installing PHP extensions (Xdebug, PCOV): the check names the missing driver and links the docs. Checking the adapter's version against Testo and Infection: later, map M14.

## Assumptions

1. `contributes.submenus` work in `view/item/context` and `view/title`; `webview/context` works in the Tests view (`S12:` 11, built).
2. Composer installs `testo/bridge-infection` under `vendor/testo/bridge-infection/` of the folder that holds `vendor/` (Composer's layout; not checked on a stand).
3. With `--no-interaction` and no config file, Infection stops with an error and does not create one. **Not verified**: S13.5 checks it first.

## Acceptance criteria

### Lens settings (check c1)

1. When the extension activates, it shall contribute `testo.codeLens.run`, `testo.codeLens.history` and `testo.codeLens.coveringTests`: boolean, scope `resource`, default `true`, each describing the lens it hides.
2. While a key is `false` for a document's folder, its provider shall return no lens for that document. When the key changes, the open editors shall update without a reload.
3. While the Settings view is shown, it shall show, under a heading «Editor», checkboxes «Run lenses», «Show history lens», «Covering tests lens» and «Test file badge» (`testo.decorations.testFiles`), written as `S12:` 21 says.

### Run All in every mode (check c2)

4. While the Tests view is shown, Run All shall be a split button. Its main part runs Run All Tests; its ▾ part opens a menu with: Run All Tests, Debug All Tests, Run All Tests with Coverage, Run All Tests with Mutation, Run All Tests with Configuration….
5. When the user right-clicks the Run All button, the native context menu shall offer the same five entries (`webviewSection == runAll`).
6. When the user picks an entry, the extension shall run every test of the workspace with the built-in profile of that kind through `runWithProfile(profile, undefined)` (`V:src/vscode/profileRuns.ts:7-13`). «with Configuration…» first shows the quick pick of `S12:` 13.

### Rerun the shown run (check c3)

7. While the Tests view shows a complete run, live or replayed, and no run is in progress, the toolbar shall show an enabled Rerun split button after Run All. Its main part repeats the shown run as `S7:` 17 does; its ▾ part offers Rerun, Rerun with Debugger, Rerun with Coverage and Rerun with Mutation (`M:IdeRun.vue:266-269`).
8. When the user picks a kind, the extension shall rebuild the shown run's request as `S7:` 17 does. It runs with the named profile of the recorded name in that kind when one exists (`S11:` 24), else with the built-in profile of that kind.
9. While the Tests view shows a complete live run, its title shall offer «Repeat Run», as for a replay.

### Coverage beside Mutation (check c4)

10. Wherever a menu offers a Testo run entry and a mutation entry, it shall also offer a Coverage entry:
    - The Explorer menu adds «Run Testo Tests with Coverage» under «Run Testo Tests», with the same `when`.
    - The editor title run menu adds «Run Testo Tests in File with Coverage».
    - A history row and the Tests view title get a submenu «Rerun ▸» with Run, Debug, Coverage and Mutation (criterion 8), in place of the single «Repeat Run» on the row.
11. When the user picks a Coverage entry of criterion 10, the extension shall run the same targets with the built-in Coverage profile.

### Mutation start made clear (check c5)

12. When the Mutations view shows no mutation run, it shall list «Mutation testing setup» for the folder of the active editor, else the first folder. Each check gets a pass or error icon and one line of text. The checks are:
    - (a) coverage driver: `testo.coverage.engine` loaded in the PHP of `PhpLocator`;
    - (b) Infection found, with its path, else «not found»;
    - (c) `vendor/testo/bridge-infection` present;
    - (d) an `infection.json5`, `infection.json` or `infection.json.dist` in the folder's working directory;
    - (e) a run that is ready: the newest complete Coverage or Mutation run passed and has its reports (`V:src/testo/infection/readiness.ts:19-37`).
13. When a check fails, its row shall offer one fix action:
    - (a) «Open Settings», which reveals the Settings view, and «How to install» (the docs link);
    - (b) and (c) «Install Infection», which asks in a modal dialog «Run `composer require --dev infection/infection testo/bridge-infection` in <cwd>?» and, on Yes, runs it in a new terminal named «Testo: install Infection»;
    - (d) «Create infection.json5», which writes the file of `D:docs/bridge/infection.md:29-36` (`$schema`, `"testFramework": "testo"`), `source.directories` from the `autoload` PSR-4 paths of `composer.json` (`V:src/testo/newTest.ts:33`), else `["src"]`, and then opens it;
    - (e) «Run All Tests with Mutation» (criterion 6).
14. When a fix action ends, or a file of check (c) or (d) changes, or a run ends, the extension shall run the checks again. The command «Testo: Check Mutation Testing Setup» runs them and reveals the view.
15. While checks (b) to (d) all pass, the list shall end with «Start: Run All Tests with Mutation».
16. If a readiness hint of `S9:` 3 is shown, then the extension shall show it as a warning with the buttons «Rerun with Mutation» (criterion 8) and «Check Setup».
17. If a Mutation profile run ends with its coverage run having started no process, then the extension shall show the warning «Mutation testing did not start: the coverage run started no Testo process. Test Results says why.» with «Check Setup».
18. If Infection exits before mutating anything (`V:src/testo/infection/model.ts:221-223`), then the error shall offer «Show Output» and «Check Setup». When its output names an unknown test framework, the error shall add «The Testo adapter testo/bridge-infection is missing.».
19. While a run in the Tests view or a history row is not of kind Coverage or Mutation, «Mutate» shall not be offered for it.

## Changes

| Area | Change |
|---|---|
| `package.json` | Keys of criterion 1; submenus `testo.rerunAs`; the menu entries of criteria 5, 9, 10, 19; commands for criteria 6, 8, 10, 13, 14. The Mutations view's welcome text is replaced by the setup list (criterion 12). |
| `src/vscode/runLenses.ts`, `historyLens.ts`, `coveringTestsLens.ts` | Read their key; fire a change on a configuration change (criterion 2). |
| `src/form/model/sidebarFields.ts`, `media/settings/` | The «Editor» rows (criterion 3). |
| `media/panel/toolbar.ts`, `src/panel/protocol.ts`, `src/panel/model/toolbar.ts` | Split buttons with a webview menu, as the S5 report menu draws one (`V:media/panel/reports.ts`); new posted actions in place of a raw command (criteria 4, 5, 7). |
| `src/testo/repeatRequest.ts`, `src/vscode/history.ts` | A kind override for Repeat (criterion 8). |
| new `src/testo/infection/setupChecks.ts` (no `vscode`) | The checks, their order, texts and fixes; the config text (criteria 12–15, 18). |
| `src/vscode/mutation/` | The setup list in the Mutations view; notices of criteria 16–18; the terminal and the file write of criterion 13. |
| `README.md`, `docs/feature-map.md` | The new settings and menus; mutation setup; map v0.9 (rows R10, M13, M14, E14). |

## Risks

- **Running composer** changes the user's project. A modal dialog shows the exact command, and nothing runs without Yes (Q6).
- **A generated `infection.json5`** may miss source folders. It is opened at once so the user can edit it.
- **The stand check of c5** needs Infection in a copy of the fixture, installed over the network by DevOps, who owns the stand (#617, note rev 5).
- **Two split buttons** make the toolbar wider: 7 icons and 2 arrows at about 250 px.

## Open questions (decided)

The lead took every recommended answer on 2026-12-26 (#617, note rev 5).

1. **Lens settings as three `resource` keys, default on, also in the Settings view?** Recommended: yes. Each lens can be hidden alone, as with IDEA's Code Vision groups, and the scope matches `testo.decorations.testFiles`. Why it matters: criteria 1–3.
2. **Run All as a split button with a webview menu, plus a right-click with the same entries?** Recommended: yes. The person asked for either, and both cost little. Why it matters: criteria 4–6.
3. **A Rerun split button for the shown run, and Repeat Run on a live run too (changes `S7:` 19)?** Recommended: yes, as IDEA's rerun split. Why it matters: criteria 7–9.
4. **Coverage beside Mutation: the Explorer menu, the editor title run menu and a «Rerun ▸» submenu on history rows and the Tests title?** Recommended: yes. Why it matters: criteria 10, 11.
5. **Hide «Mutate» on Run and Debug runs (changes `S9:` 2)?** Recommended: yes. They can never be mutated, and «Rerun with Mutation» covers them. Why it matters: criterion 19.
6. **«Install Infection» runs composer after a modal confirm, not only copies the command?** Recommended: yes. One click fixes two checks, and the dialog shows exactly what runs. Why it matters: criterion 13 and the first risk.
7. **«Create infection.json5» from composer's `autoload` paths?** Recommended: yes. Infection needs a config to know what to mutate (assumption 3), and the autoload paths are the code under test. Why it matters: criterion 13.

## Test plan

| Criteria | Test |
|---|---|
| 1, 5, 9, 10, 19 | Unit on the manifest: keys, defaults and scope; the submenu; `when` clauses (as `test/unit/historyMenus.test.ts`). |
| 2 | Extension test: a lens appears, the key is set to `false`, the lens is gone. One test per provider. |
| 3 | Unit on `sidebarFields`: the «Editor» rows and their keys. |
| 4, 7 | Webview DOM tests: split parts, the menu entries, the disabled Rerun while a run is in progress or none is shown. |
| 6, 8, 11 | Extension test: each entry starts its profile with the expected targets (the process command line on `test/fixtures/workspace`). Unit on `repeatRequest` with a kind override and a named profile. |
| 12–15, 18 | Unit on `setupChecks` with fake file and process probes: each check passing and failing, the fix per row, the order, the config text from a `composer.json`, the framework error text. |
| 16, 17 | Unit on the notice builders: severity, text, buttons. |
| 13 (terminal and dialog), 12 (view), assumption 3 | Stand check: a copy of the fixture without Infection shows checks (b)–(d) failing; Install, Create and Start lead to a mutation run; screenshots attached. |

## Task slices (build order)

| # | Slice | Criteria | Needs |
|---|---|---|---|
| S13.1 | Lens settings | 1–3 | Q1 |
| S13.2 | Run All and Rerun split buttons, Repeat for a live run, kind override | 4–9 | Q2, Q3 |
| S13.3 | Coverage entries and the «Rerun ▸» submenu | 10, 11 | S13.2 (kind override); Q4 |
| S13.4 | Mutation notices and «Mutate» only on coverage runs | 16, 17, 18, 19 | S13.2 (Rerun with Mutation); Q5 |
| S13.5 | Mutation setup checks, fixes and the command; assumption 3 checked first | 12–15 | S13.2 (criterion 6); Q6, Q7 |
