# Spec S18: a «Mutant Diff» view under the Mutations tree, double-click to the code, a line-number menu

| | |
|---|---|
| Version | 0.1 |
| Date | 2026-12-26 |
| Status | Approved |
| Approved by | the lead, under the person's delegation, 2026-12-26 (#676): «S18 v0.1 approved, Q1–Q4 as recommended: (a) a «Mutant Diff» webview view under «Mutations» with «Open Diff in Editor» kept; select on click, double-click / Enter to source; unified first; one «Mutants on This Line…» entry» |
| Item | #676, #677, #678; map `docs/feature-map.md` rows M5, M6, M7 |
| Amends | `S9:` criterion 16 (a click on a mutant no longer opens an editor; «Edit Source» goes to the column) |

Prefixes:

| Prefix | Source |
|---|---|
| `P:` | IDEA plugin repo root `github.com/j-plugins/testo-plugin` @ `922ffea`; `K:` is `P:src/main/kotlin/com/github/xepozz/testo/`; `KI:` is `K:infection/`; `B:` is `P:src/main/resources/messages/TestoBundle.properties` |
| `V:` | this extension, `1.x` @ `9434de5` |
| `S9:` `S17:` | `docs/specs/s9-mutation.md`, `s17-infection-options.md` |

## Goal

The person asks for three things IDEA has (#676–#678, their words on the items): a panel below the mutation tree that shows what the selected mutant changes, with a switch of the diff view mode; a double-click on a mutant that opens its code; Apply and Ignore on the mutant and, where VS Code allows, on the editor line. Most of #678 is built (`S9:` 20, 21, 24). This spec covers only the gap.

## Scope

**In scope:** a webview view «Mutant Diff» that follows the selection (Q1), its mode switch, Apply/Revert on it; click, double-click and Enter on a mutant row (Q2); «Edit Source» at the mutant's column; a «Mutants on This Line…» entry on a right-click of a marked line number (Q4); an end-to-end test of Apply, Revert and Ignore.

**Out of scope:** IDEA's details pane under the diff and its «Show Raw Output» toggle (`KI:TestoMutationActions.kt:383-391`): the details stay in the row tooltip and «Show Output» (`S9:` 16). Syntax colours in the view (Risks). A clickable gutter icon (`S9:` assumption 3).

## Assumptions

1. A snippet is a few lines, so a line diff needs no npm package: a small LCS in a module without `vscode`. If a package is used after all, it gets a section in `THIRD-PARTY-NOTICES.md`.
2. A tree item's command runs once per click, and no event tells a double-click (`@types/vscode` 1.100, `index.d.ts:12275-12281`). Two clicks on the same row within 500 ms count as a double-click. Not verified: how `workbench.list.openMode: doubleClick` changes this; slice S18.2 checks both values first.
3. An extension keybinding `enter` with `focusedView == testo.mutations` takes precedence over the list's own Enter. Not verified; S18.2 checks it first.
4. The menu `editor/lineNumber/context` and the context key `editorLineNumber` exist in VS Code 1.100 (`V:package.json:24`). Not verified here; S18.3 checks it first.

## Current state (from the code)

- **IDEA's panel**: tree above, diff below, output under the diff (`KI:TestoMutationPanel.kt:108,115-116,138-148`). Selecting a node redraws the details (`:156`): a `SimpleDiffRequest` of the snippet, numbered from its first line, sides «Original» / «Mutant» (`:308-331,369-373`; `B:201-202`), with Apply Mutation in the diff's toolbar, which turns into Revert once the file holds the mutant (`:333-334`). The platform's diff panel has its own side-by-side / unified switch.
- **IDEA's navigation**: double-click and Enter open the source (`KI:TestoMutationPanel.kt:153-154`) at the line and column of the mutant's byte offset (`:438-455`).
- **IDEA's gutter**: a click on the icon opens «Mutants on Line N» with its actions (`KI:TestoMutationEditorMarks.kt:264-273`).
- **The extension's click**: the mutant row's command is Show Diff (`V:src/vscode/mutation/mutationsView.ts:229`); the tree is made with `canSelectMany` and no selection listener (`:63`). Show Diff opens `vscode.diff` as a preview tab, the whole file while it is unchanged (`V:src/vscode/mutation/mutationOpeners.ts:32-42`; `V:src/testo/infection/diff.ts:24-36`). Keyboard selection opens nothing.
- **«Edit Source»** opens the file at the mutant's line, column 0 (`V:src/vscode/mutation/mutationOpeners.ts:52-61`). `start` is a UTF-8 byte offset (`V:src/testo/infection/model.ts:61-63`); the line comes from the text log, else from that offset (`V:src/testo/infection/mutantLine.ts:9-21`).
- **Apply, Revert, Ignore**: in the row's menu while the file holds the snippet (`V:package.json:1427-1441`; contexts `V:src/testo/infection/apply.ts:16,102-110`; edits `V:src/vscode/mutation/mutationEdits.ts:18-73`). On a marked line: the hover «Mutants on Line N» and Code Actions (`V:src/vscode/mutation/mutationLineActions.ts:42-69`; entries `V:src/testo/infection/editorMarks.ts:172-181`). No `editor/lineNumber/context` entry: not found in `V:package.json`.
- **The container `testo-mutations`** holds «Mutations» and «Mutation Runs» (`V:package.json:226-238`); `S17:` 1 puts «Infection Options» first (approved, not built).
- **Tests**: the extension test runs Show Diff only (`V:test/extension/mutations.test.ts:108,138`); nothing runs Apply, Revert or Ignore in VS Code. The menu test exempts Show Diff as the row command (`V:test/unit/infection/mutationMenus.test.ts:56`).

## Acceptance criteria

1. When the extension activates, the container `testo-mutations` shall hold the webview view «Mutant Diff» (`testo.mutantDiff`, under `testo.enabled`) right after «Mutations» (Q1).
2. When exactly one mutant whose code is known is selected in «Mutations», by mouse or keyboard, the view shall show its diff: the title «<mutator> · <file name>», the sides «Original» and «Mutant», line numbers from the mutant's first line (1 when unknown), changed lines in the theme's diff colours, and in each changed pair of lines the part between their common start and end marked.
3. While no mutant, more than one row, or a file or group row is selected, the view shall show «Select a mutant to see what it changes.»; while the selected mutant's code is not known, «The code of this mutant arrives once Infection finishes.».
4. When the user picks «Unified» or «Side by Side» in the view's title (one shown at a time), the view shall redraw in that mode and keep it for later selections and after a restart; the first mode is unified (Q3).
5. While the shown mutant can be applied (row context `testoMutant.apply*`), the view's title shall offer «Apply Mutation»; while it can be reverted (`testoMutant.revert`), «Revert Mutation»; otherwise neither. Running one shall do what the row menu does (`S9:` 20), and the title shall then offer the other.
6. While a mutant is shown, the view's title shall offer «Open Diff in Editor», which opens today's editor diff (`S9:` 16, Q4 of S9).
7. When the user clicks a mutant row once, the extension shall open no editor (Q2).
8. When the user double-clicks a mutant row (assumption 2) or presses Enter on it (assumption 3), the extension shall open its source as «Edit Source» does.
9. When the extension opens a mutant's source, it shall put the cursor at the line it opens today and at the column of the mutant's `start` in the file as saved at the run, counted in UTF-16 units; if `start` is unknown or lies on another line, then at column 0.
10. While the active editor's file has marked lines, a right-click on a marked line's number shall offer «Mutants on This Line…», which opens a Quick Pick titled «Mutants on Line N» with the hover's entries (`S9:` 24); picking one runs it (Q4).
11. When the user applies, reverts or ignores a mutant of the fixture's run, the file shall read the mutant, the original, or `// @infection-ignore-all` above the statement, and one undo shall restore it (`S9:` 20, 21; regression test only).

## Changes

| Area | Change |
|---|---|
| `package.json` | The view; `view/title` entries for the mode switch, Apply, Revert, Open Diff in Editor; the `enter` keybinding; the `editor/lineNumber/context` entry. |
| new `src/testo/infection/snippetDiff.ts` (no `vscode`) | Line diff, pairs, marked ranges, line numbers (criterion 2). |
| new `src/vscode/mutation/mutantDiffView.ts`, `media/mutantDiff/` | The view, its page, its context keys (criteria 1–6). |
| `src/vscode/mutation/mutationsView.ts`, `mutationOpeners.ts` | Selection listener; double-click; the column (criteria 7–9). |
| `src/vscode/mutation/mutationLineActions.ts` | The Quick Pick (criterion 10). |
| `README.md`, `docs/feature-map.md` | The view and the menus; rows M5, M7: S18. |

## Risks

- **Height**: a fourth view in the container. The view starts expanded; VS Code keeps the sizes a user sets.
- **No syntax colours** in the view; «Open Diff in Editor» keeps them.
- **The double-click heuristic** may also fire on two slow single clicks; 500 ms keeps that rare.

## Open questions

The lead took the recommended answers to Q1–Q4 on 2026-12-26 (#676).

1. **Where the diff goes (hard to undo).** (a) The webview view «Mutant Diff» under the tree, with its own drawing of the snippet and its own switch; (b) the editor diff of today opened on every selection (preview, focus kept in the tree), with Apply/Revert and «Toggle Inline View» in `editor/title`. Recommended: (a). It is the panel below the tree the person asked for, it numbers the snippet from its real line as IDEA does, and it leaves the editor to the user's code; (b) puts every selection into the editor area. Why it matters: with (b), criteria 1–6 become one criterion, and criterion 7 changes.
2. **What a single click does.** Recommended: select only (the view follows), double-click and Enter to the source, as IDEA. Alternative: a click opens the source, the view follows keyboard selection. Why it matters: criteria 7, 8.
3. **The first mode.** Recommended: unified, because a sidebar is narrow and IDEA too keeps the last mode chosen. Why it matters: criterion 4.
4. **The line-number menu: one entry with a Quick Pick, or static entries Apply / Ignore / Rerun?** Recommended: one entry. A menu entry cannot depend on the line's mutants, and a line often has several, as IDEA's popup lists. Why it matters: criterion 10.

## Test plan

| Criteria | Test |
|---|---|
| 1, 5, 6, 10 | Unit on the manifest: the view, its order, `when` of the title entries and the line-number entry (as `test/unit/infection/mutationRunsManifest.test.ts`, `mutationMenus.test.ts`). |
| 2 | Unit on `snippetDiff`: pairs, marked ranges, numbering, CRLF. |
| 2–4 | DOM test of the page (as `test/unit/panel/dom/`): both modes, both texts. |
| 7–9 | Unit on the double-click timing and the column (a multi-byte line); extension test: Enter on a row opens the file at the column. |
| 11 | Extension test on `test/fixtures/workspace`: apply, revert, ignore, undo. |

## Task slices (build order)

| # | Slice | Criteria | Needs |
|---|---|---|---|
| S18.1 | The view: diff, texts, mode switch, Apply/Revert, Open Diff in Editor | 1–6 | Q1, Q3 |
| S18.2 | Click, double-click, Enter, the column | 7–9 | S18.1; Q2; assumptions 2, 3 checked first |
| S18.3 | The line-number menu and the end-to-end test | 10, 11 | Q4; assumption 4 checked first |
