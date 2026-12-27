# Spec S22: a run shows the Testo views, the bottom panel is «Testo Channels», the root is selected

| | |
|---|---|
| Version | 0.1 |
| Date | 2026-12-27 |
| Status | Approved |
| Approved by | the lead, under the person's delegation, 2026-12-27 (#774): «S22 v0.1 approved, under the person's full delegation (project overlay), with the recommended answers. Q1: switch at every run; an opt-out setting goes in the feature map as «later». Q2: reveal «Testo Channels» after VS Code's own Test Results view; testing.openTesting is left alone. Q3: reveal at the run's start.» |
| Item | #774 |
| Amends | `S4:` 2; `S12:` 8, 18 and Q6 (the person now wants the sidebar to switch) |

Prefixes:

| Prefix | Source |
|---|---|
| `K:` | IDEA plugin `github.com/j-plugins/testo-plugin` @ `922ffea`, folder `src/main/kotlin/com/github/xepozz/testo/` |
| `V:` | this extension, `1.x` @ `7aa9fca` (release 1.3.0) |
| `S4:` `S9:` `S12:` | `docs/specs/s4-testo-panel.md` 0.4, `s9-mutation.md` 0.4, `s12-sidebar.md` 0.1 |

## Goal

The person asked (#774, their words on the item, paraphrased): when Testo tests run, switch to the Testo sidebar and open the Testo channels in the bottom panel, whose tab should be named «Testo Channels»; select the root node at the start, so the channels show the whole run; in a mutation run, show the tests while the tests run and the Mutations view once Infection starts.

## Scope

**In scope:** what a live run, a replay and an Infection start show; the bottom panel's title; the selection at a run's start.

**Out of scope:** VS Code's own Test Results view and the user's `testing.openTesting` setting (Q2); a setting to turn the switch off (Q1; map row R12, later); the Coverage view.

## Assumptions

1. `<view id>.focus` with `{ preserveFocus: true }` opens a view, resolving it, and leaves the keyboard focus where it was; the code already relies on it (`V:src/panel/panelView.ts:65-72`). Not verified in VS Code's source; S22.1 checks it on the stand.
2. A panel container with one view shows one tab; when the container title and the view name are equal, the tab reads that name once. Not verified; S22.1 checks it on the stand.
3. IDEA: activating the Run tool window at a run's start and selecting the root are platform behaviour; the plugin only names `ToolWindowId.RUN` (`K:infection/TestoMutationExecutor.kt:16`). Platform code not read. Every Infection start adds a tab and calls `window.show()` (`K:infection/TestoMutationService.kt:140-151`; `K:infection/TestoMutationToolWindow.kt:33-64`); a rerun of chosen mutants does not touch the tool window (`K:infection/TestoMutationService.kt:273-350`).

## Current state (from the code)

- Containers: activity bar `testo` and `testo-mutations`, panel `testo-panel` titled «Testo» (`V:package.json:184-203`) with one view `testo.panel` named «Testo» (`:226-232`).
- The bottom view is revealed once per run, at the first started test, and only if it was resolved before (`V:src/panel/panelSession.ts:90-98`); unit tests pin it (`V:test/unit/panel/panelSession.test.ts:106-127`). Nothing reveals the `testo` container (no caller of `testo.results.focus` or `workbench.view.extension.testo` in `V:src/`).
- A live run begins in `begin` (`V:src/vscode/testRunner.ts:228-247`); a replay calls the same `runStarted` (`V:src/testo/runReplay.ts:45-47`).
- `runStarted` clears the selection (`V:src/panel/panelSession.ts:76-83`). With nothing selected the bottom view builds only Output (`V:media/panel/output.ts:65-66`, `S4:` 23); with the root `root` selected it builds the whole run's aggregate tabs (`V:src/panel/model/tabContent.ts:18-45`). A click on «Test Results» selects `root` (`V:media/panel/tree.ts:111,148-150,172-175`; `V:src/panel/model/runTree.ts:41`). The description reads «whole run» for both (`V:src/panel/panelSession.ts:42-43,246-251`).
- A Mutation run's coverage run is a run of tests; when it ends, Infection starts (`V:src/extension.ts:237`; `V:src/vscode/mutation/mutationStarter.ts:51,158-180`), and `follow` shows the live run in the Mutations view without revealing it (`V:src/vscode/mutation/mutationCommands.ts:105-116`). The view is focused only on «Show Mutations» or a busy start (`:174-178,183-191`).

## Acceptance criteria

1. When a live run begins (any entry point, a Mutation run's coverage run included), the extension shall show the `testo` container with its Tests view and leave the keyboard focus where it was.
2. When a live run begins, the extension shall show the bottom view `testo.panel`, also if it was never opened in this window, and leave the keyboard focus where it was.
3. When the extension activates, the bottom panel's tab shall read «Testo Channels» (container `testo-panel` title and view `testo.panel` name); the ids stay, so a user's layout is kept.
4. When a run begins, live or a replay, the session shall select the root, so the Tests view marks «Test Results» and the bottom view shows the whole run's tabs (Output, All, one per channel) with the description «whole run».
5. While a run streams, the session shall keep a node the user selected; only the next run's start selects the root again.
6. When a replay begins, the extension shall not show the `testo` container and shall reveal the bottom view as today (first test, only if resolved).
7. When Infection starts (after a Mutation run's coverage run, from Mutate, or by Rerun Mutation Testing), the extension shall show the `testo-mutations` container with the Mutations view showing that run, and leave the keyboard focus where it was.
8. If Infection does not start (the tests did not pass, a refusal, a setup notice), then the extension shall not switch to the `testo-mutations` container. A rerun of chosen mutants shall not switch containers either.

## Changes

| Module | Change |
|---|---|
| `package.json` | Title and view name «Testo Channels» (criterion 3). |
| `src/panel/panelSession.ts` | A run starts with `root` selected; a live start shows both views, a replay keeps the first-test reveal (criteria 1, 2, 4–6). |
| `src/panel/panelView.ts`, `src/vscode/testRunner.ts` | The views' reveal on a live start, with the focus kept (criteria 1, 2). |
| `src/vscode/mutation/mutationCommands.ts` | `follow` reveals the Mutations view with the focus kept (criteria 7, 8). |
| `docs/feature-map.md` | R4 names «Testo Channels»; row R11 (S22), «later» row R12 (Q1); the S22 line. |

## Risks

- Switching the sidebar takes the Explorer or the Testing view away at every run: the reason of `S12:` Q6. The person asked for it; Q1 keeps an opt-out for later.
- VS Code's Test Results view also opens in the panel when a run starts (`testing.openTesting`; its default is not verified here) and may cover «Testo Channels» (Q2).

## Open questions (all decided as recommended, #774)

1. **Switch the sidebar at every run, or behind a setting?** Recommended: at every run, as the person asked and IDEA does by default; a «later» row in the feature map for an opt-out setting. Why it matters: criteria 1 and 7, and one more setting.
2. **VS Code's Test Results view opens in the same panel at a run's start: what then?** Recommended: reveal «Testo Channels» after the run is created, so it is the panel shown, and leave the user's `testing.openTesting` alone; the stand check of S22.1 confirms the order. Why it matters: criterion 2 may be undone by VS Code.
3. **Reveal at the run's start, or at its first test as `S4:` 2 does today?** Recommended: at the start, so the output of a run that fails before its first test (a PHP error, a missing config) shows; IDEA activates its Run window at the start. Why it matters: criteria 1, 2 and their tests.

## Test plan

| Criteria | Test |
|---|---|
| 2, 4–6 | `test/unit/panel/panelSession.test.ts`: a live start reveals both views, resolved or not; `view.selected` is `root` after `runStarted`; a user selection survives later events; a replay reveals nothing at the start. The two tests at `:106-127` change with them. |
| 4 | `test/unit/panel/dom/output.test.ts`: with `root` selected the bottom view builds Output, All and the channel tabs. |
| 3 | `test/unit/` on the manifest: title and view name «Testo Channels», ids unchanged. |
| 1, 2 | `test/extension/`: after a run, `testo.results` and `testo.panel` are visible. Stand: the focus stays in the editor; the panel tab reads «Testo Channels» once. |
| 7, 8 | `test/extension/` (Mutation run on the fixture): the Mutations view is visible once Infection starts; a run with a failing test leaves the `testo` container shown. |

## Task slices (build order)

1. **S22.1, the run shows the Testo views and the root** (criteria 1–6): manifest, session, views, runner; the tests above; the stand checks of assumptions 1, 2 and Q2. Needs nothing.
2. **S22.2, Infection shows the Mutations view** (criteria 7, 8). Needs S22.1 (the same reveal with the focus kept).
