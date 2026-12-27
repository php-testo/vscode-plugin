# Spec S21: a CodeLens or «Run with Arguments» run reruns in every kind

| | |
|---|---|
| Version | 0.1 |
| Date | 2026-12-27 |
| Status | Approved |
| Approved by | the lead, under the person's delegation, 2026-12-27 (#775): «S21 v0.1 approved, as you recommended. Q1: yes, the input box every time. Q2: no lens entries here, add a «later» row to the feature map.» |
| Item | #775 |
| Amends | none: the limit is in the code, not in a criterion (`S13:` 8 says «a kind» with no exception) |

Prefixes:

| Prefix | Source |
|---|---|
| `K:` | IDEA plugin `github.com/j-plugins/testo-plugin` @ `922ffea`, folder `src/main/kotlin/com/github/xepozz/testo/` |
| `V:` | this extension, `1.x` @ `05eee4c` |
| `S2:` `S7:` `S8:` `S9:` `S13:` | `docs/specs/s2-discovery-selectors.md`, `s7-run-history.md`, `s8-editor-helpers.md`, `s9-mutation.md`, `s13-run-modes-and-mutation-setup.md` |

## Goal

The person reran a suite started from a CodeLens and got «This run came from a CodeLens or Run with Arguments and repeats only as a Run.» (#775, their words on the item). A rerun shall repeat such a run in the kind the user picks, as it does for a run of tests.

## Scope

**In scope:** a rerun of a CodeLens run («Run group», «Run suite», «Run all»; `S2:` 29–31) and of a «Run with Arguments» run (`S8:` 16) in Run, Debug, Coverage and Mutation; the kind recorded for it.

**Out of scope:** Debug, Coverage and Mutation entries on the lenses themselves (Q2; map row F19, later); VS Code's own «Rerun Last Run» of the Test Explorer, which runs profile requests and never sees a CodeLens run (not verified, assumption 4).

## Assumptions

1. A CodeLens run is one Testo process per folder in any kind: the plan of a job with a scope does not read the kind (`V:src/vscode/folderRun.ts:185-187`), and a job takes its kind and the scope folder as arguments (`V:src/vscode/testRunner.ts:193-200`).
2. A Mutation rerun of a scope runs its coverage as one process, so the one-process rule of `S9:` 1 holds.
3. IDEA has no such limit: the markers on `new ApplicationConfig`, `new SuiteConfig` and `#[Group]` carry every executor (`K:tests/TestoTestRunLineMarkerProvider.kt:32,126-128`), and those contexts set the config file and suites of the run configuration (`K:launch/TestoRunContexts.kt:62-75`), which any executor reruns.
4. VS Code's Test Explorer rerun repeats requests made through a run profile; a CodeLens run is created by the extension (`V:src/vscode/testRunner.ts:69-75`). Not verified; nothing here depends on it.

## Current state (from the code)

- The message and the rule: `SCOPE_RUN_ONLY` and `repeatsIn`, which allows a scope only in its recorded kind or in Run (`V:src/testo/repeatRequest.ts:71-82`); shown by the rerun at `V:src/vscode/history.ts:226-229`. A unit test pins it (`V:test/unit/repeatRequest.test.ts:194-216`).
- Where the user meets it: the Rerun split button of the Tests view, «Rerun with Debugger», «… with Coverage», «… with Mutation» (`V:media/panel/toolbar.ts:42-51`), and «Rerun As» of a History row; both run `testo.rerun.<kind>` (`V:src/vscode/history.ts:81`).
- A plain Rerun of a scope runs it again through `runScope` (`V:src/vscode/history.ts:237-243`; `V:src/extension.ts:198-204`), which always starts a Run job (`V:src/vscode/testRunner.ts:69-75`).
- A Debug run is refused under a command prefix (`V:src/vscode/testRunner.ts:149`); the same refusal reaches a scope once it runs as Debug.
- «Run with Arguments» reruns through its input box filled with the run's arguments, so an imported run never runs arguments the user has not seen (`V:src/vscode/runWithArguments.ts:25-32`); the box starts a Run (`:44,54`).
- The lenses offer Run only (`V:src/discovery/runLenses.ts:37,50`).

## Acceptance criteria

1. When the user reruns a CodeLens run in Debug, Coverage or Mutation, the extension shall run the same scope (folder, config file, suites, groups) in that kind, as a run of tests in that kind runs (its profile settings, reports, coverage, Infection after the coverage run).
2. When the user reruns a CodeLens run with Rerun (no kind picked), the extension shall run it in the kind recorded in its `run.json` (`S7:` 2).
3. When a CodeLens run starts in a kind, the extension shall record that kind in its `run.json`, so History lists and replays it as a run of that kind.
4. When the user reruns a «Run with Arguments» run in a kind, the extension shall open the «Run with Arguments» input box filled with its arguments and naming that kind, and on confirm run the arguments in that kind (Q1).
5. If a rerun in a kind cannot run in that folder (Debug under a command prefix, an active preset that refuses the kind, a coverage engine that is not loaded), then the extension shall refuse it with the message a run of tests in that kind gets, and start no process.
6. When any rerun of a CodeLens or «Run with Arguments» run starts, the extension shall show no «… repeats only as a Run.» message.

## Changes

| Module | Change |
|---|---|
| `src/testo/repeatRequest.ts` | `repeatsIn` and `SCOPE_RUN_ONLY` go; the kind of a scope rerun is picked as for tests (criteria 1, 2, 6). |
| `src/vscode/testRunner.ts` | A scope runs in the job of the kind given, Debug, Coverage and Mutation included (criteria 1, 3, 5). |
| `src/vscode/history.ts`, `src/extension.ts` | The rerun passes the picked or recorded kind to the scope runner (criteria 1, 2). |
| `src/vscode/runWithArguments.ts` | The box takes a kind and names it in its title (criterion 4). |

## Risks

- Arguments typed for «Run with Arguments» may hold their own coverage options; in Coverage the extension's options come with them, and Testo reads both. The box shows the arguments before the run.

## Open questions (both decided as recommended, #775)

1. **«Run with Arguments» in a kind: always through the filled input box, or straight away for a run recorded on this machine?** Recommended: always through the box, as today for Run; one rule, and an imported run cannot start unseen arguments (`V:src/vscode/runWithArguments.ts:25-28`). Why it matters: criterion 4 and its test.
2. **Debug, Coverage and Mutation on the lenses too, as IDEA's markers offer every executor?** Recommended: not in this spec; a «later» row in the feature map, so this fix stays one slice. Why it matters: the scope of the item; a second slice if yes.

## Test plan

| Criteria | Test |
|---|---|
| 1, 2, 6 | `test/unit/repeatRequest.test.ts`: the kind a scope rerun takes, picked or recorded; no `SCOPE_RUN_ONLY`. |
| 1, 3 | `test/extension/`: «Run suite» from a lens, then «Rerun with Coverage»: argv carries the suite and the coverage options, coverage is added, `run.json` records `coverage`; then Rerun repeats it as Coverage. |
| 4 | `test/extension/`: rerun a «Run with Arguments» run with Debug: the box opens filled, its title names Debug. |
| 5 | `test/unit/` on the refusal of a Debug scope job under a command prefix, as for a test run. |

## Task slices (build order)

1. **S21.1, CodeLens runs in every kind** (criteria 1–3, 5, 6): repeat request, runner, history, extension; the tests above. Needs nothing.
2. **S21.2, «Run with Arguments» in a kind** (criterion 4). Needs S21.1 (the runner takes a kind).
