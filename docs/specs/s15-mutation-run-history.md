# Spec S15: a collapsible list of mutation runs in the Mutations container

| | |
|---|---|
| Version | 0.2 (from the S15.1 review: criterion 2 names the outcome rule, IDEA's; Q5; 0.1: the draft) |
| Date | 2026-12-26 |
| Status | Approved |
| Approved by | the lead, under the person's delegation, 2026-12-26 (#639): «S15 v0.1 approved by the lead, 2026-12-26, Q1-Q4 as recommended»; then v0.2, approved by the lead, 2026-12-26, with Q5 as recommended: IDEA's rule (`mutationVerdict` order) |
| Item | #639; map `docs/feature-map.md` row M10 |
| Amends | `S9:` criterion 15 (the archived runs are also listed in a view, not only in «Select Mutation Run…») |

Prefixes:

| Prefix | Source |
|---|---|
| `P:` | IDEA plugin repo root `github.com/j-plugins/testo-plugin` @ `24f4fb0`; `KI:` is `P:src/main/kotlin/com/github/xepozz/testo/infection/`; `B:` is `P:src/main/resources/messages/TestoBundle.properties` |
| `V:` | this extension, `1.x` @ `ab698e9` |
| `S7:` `S9:` `S12:` | `docs/specs/s7-run-history.md` v0.9, `s9-mutation.md` v0.4, `s12-sidebar.md` v0.1 |

## Goal

The person wants a collapsible list of past mutation runs on the Mutations panel, as in IDEA. In IDEA these runs are saved inside the coverage test run, in a folder of their own (#639, their words on the item). The extension already keeps those runs, but the only way to reach them is a quick pick.

## Scope

**In scope:** a tree view «Mutation Runs» under «Mutations», with its rows, its row actions and its updates.

**Out of scope:** storage and retention, which `S9:` 26 and 27 already build. Deleting one mutation run on its own: IDEA has no such action, and a mutation run goes with its Testo run. Moving «Mutations» into the Testo sidebar: Q2.

## Current state (from the code)

- **IDEA has no list in its Mutations window.** Its history is a popup from the history button of the Mutation cell, in the Run window's reports row (`KI:TestoMutationCell.kt:58-63,249-254`). The popup is titled «Mutation Runs» and lists only the shown Testo run's mutation runs (`:413`; `B:277-279`). Its rows read «date · MSI n% (or Mutants d/t while running) · N escaped · elapsed» (`KI:TestoMutationCell.kt:436-444`), newest first. Choosing a row opens that run (`:419`). There is no context menu, no delete and no mark on the shown run.
- **IDEA keeps** 5 mutation runs per Testo run in `<run>/infection/<ms>/` (`KI:TestoMutationArchive.kt:54-55`).
- **The extension keeps** 5 per process in `<run folder>/p<N>/infection/<ms>/` and drops them with their Testo run (`S9:` 26, 27).
- **The extension's catalog** of kept and running mutation runs already exists (`V:src/testo/infection/catalog.ts:32`), with the row text (`V:src/testo/infection/viewText.ts:51`) and the order pinned first, then newest first (`:67`).
- **«Select Mutation Run…»** shows that catalog as a quick pick (`V:src/vscode/mutation/mutationCommands.ts:207-225`). «Mutation Runs…» on a Testo run shows only its runs (`:63`; `S9:` 2), as IDEA's popup does.
- **Containers:** «Mutations» is the only view of the container `testo-mutations` (`V:package.json:184-186,227-231`). It is a tree view (`V:src/vscode/mutation/mutationsView.ts:54`).

## Acceptance criteria

1. When the extension activates, the container `testo-mutations` shall hold a second tree view «Mutation Runs» (`testo.mutationRuns`) after «Mutations», shown under `testo.enabled`, collapsed by default (Q1).
2. While the view is shown, it shall list every kept and every running mutation run of the run history, pinned first, then newest first, as «Select Mutation Run…» does (Q3). A row's label shall be the picker text of `S9:` 15. Its description shall be the start date and time. Its icon shall be the mutation run's outcome, a spinning icon while it runs, or a pin when pinned. The outcome is IDEA's (`KI:TestoMutationModel.kt:338,357-363,370`; its popup row icon, `KI:TestoMutationCell.kt:418`), in this order (Q5): failed when the run has a failure reason; cancelled when the user stopped it or its rerun (`KI:TestoMutationModel.kt:351`); failed when a mutant escaped, or when Infection exited with a code other than 0 before its first mutant; else passed.
3. While a mutation run is shown in «Mutations», its row shall carry the description suffix «· shown».
4. When the user clicks a row, «Mutations» shall show that run, as picking it in «Select Mutation Run…» does.
5. If the row's folder cannot be read, then the extension shall show «Cannot read the mutation run in <folder>.» and drop the row.
6. When the user right-clicks a row, the menu shall offer:
   - «Pin» or «Unpin» (`S9:` 15);
   - «Open Mutation Report», only when the run has a report;
   - «Rerun Mutation Testing» (`S9:` 19), not while that run is in progress;
   - «Reveal Test Run», which selects its Testo run in «History» (`S12:` 16).
7. When a mutation run starts, finishes, is archived or pruned, or a Testo run is deleted or cleared (`S9:` 27), the list shall change to match.
8. While there is no mutation run, the view shall show «No mutation runs yet.» (`B:279`).

## Changes

| Area | Change |
|---|---|
| `package.json` | The view, its welcome text, and the `view/item/context` entries of criterion 6. |
| new `src/vscode/mutation/mutationRunsView.ts` | A `TreeDataProvider` over `mutationCatalog`, `pickerOrder` and `pickerText`. Refreshes on the archive and run events the quick pick already reads (criteria 2–8). |
| `src/testo/infection/viewText.ts` (no `vscode`) | The row's description and icon kind (criteria 2, 3). |
| `README.md`, `docs/feature-map.md` | The view; map v0.11 (row M10: S15). |

## Risks

- **Height.** A second view splits the container's height. It starts collapsed, and VS Code keeps its size.
- **Cost of a refresh.** Each refresh reads every `mutation.json` of the history: 5 per process at most, within S7's retention.

## Open questions

The lead took every recommended answer to Q1–Q4 and Q5 on 2026-12-26 (#639).

1. **Where does the list go: a second view in the Mutations container, a «History» node at the top of the Mutations tree, or child rows under each Testo run in «History»?** Recommended: a second view. It is the collapsible section the person asked for, the mutants tree stays as it is, and a view can move on its own later. Why it matters: criterion 1 and Q2.
2. **The offer to move «Mutations» into the Testo sidebar.** Recommended: do not move it in S15. If it moves later, «Mutation Runs» moves with it under the same id, with no change to this spec. Each sidebar section is at least 120 px high (`S12:` assumption 2), so «Settings», «Tests», «Mutations», «Mutation Runs» and «History» together leave the tree little room. With Q1's second answer, a node inside the Mutations tree, the sidebar gets only one more section. Why it matters: criterion 1, and the layout of `S12:` 1 if the move happens.
3. **Does the list show every Testo run's mutation runs, or only the shown run's, as IDEA's popup does?** Recommended: every run's, with the Testo run in the label, as «Select Mutation Run…» does. IDEA's per-run list stays as «Mutation Runs…» on a run (`S9:` 2). Why it matters: criterion 2.
4. **No delete on a row?** Recommended: none. IDEA has none, 5 per process are kept, and deleting the Testo run deletes them. Why it matters: criterion 6.
5. **Which rule gives a row its outcome icon: IDEA's verdict, or the one S15.1 built (`V:src/testo/infection/viewText.ts:78-82` at `e1380b8`: stopped is cancelled, exit 0 without a failure reason is passed, anything else is failed)?** Decided by the lead, 2026-12-26: IDEA's rule (raised in the S15.1 review). Recommended: IDEA's, as criterion 2 now says. The two differ in four cases. A run that exits 0 with an escaped mutant is failed in IDEA and passed in S15.1. A run that exits with a non-zero code after its first mutant, with none escaped, is passed in IDEA and failed in S15.1. A stopped run with a failure reason is failed in IDEA and cancelled in S15.1. A run whose rerun was stopped (`rerunStopped`) is cancelled in IDEA and judged by its exit code in S15.1. With IDEA's rule the same archive shows the same icon in PhpStorm and VS Code; `mutationOutcome` then also reads `rerunStopped`, `escaped` and `mutants`, which the summary already holds (`V:src/testo/infection/archiveSummary.ts:35-50`). Why it matters: criterion 2, its test, and a follow-up to S15.1.

## Test plan

| Criteria | Test |
|---|---|
| 1, 6, 8 | Unit on the manifest: the view, `visibility`, the welcome text, the menu entries and their `when` clauses (as `test/unit/historyMenus.test.ts`). |
| 2, 3 | Unit on `viewText`: the label, the description with and without «· shown», the icon per outcome (a failure reason while stopped; stopped; a stopped rerun; an escaped mutant with exit 0; a non-zero exit before the first mutant and after one; exit 0 with no mutant), running and pinned, the order. |
| 4, 5, 7 | Extension test on `test/fixtures/workspace`: archived runs make rows; a click shows the run; a missing folder gives the error and the row is gone; a new run adds a row and deleting its Testo run removes it. |

## Task slices (build order)

| # | Slice | Criteria | Needs |
|---|---|---|---|
| S15.1 | The view, its rows and the click | 1–5, 7, 8 | Q1, Q3 |
| S15.2 | The row menu | 6 | S15.1; Q4 |
