# Spec S9: mutation testing

| | |
|---|---|
| Version | 0.4 |
| Date | 2026-12-23 |
| Status | Approved |
| Approved by | the lead, under the person's delegation, 2026-12-23 (#496, note rev 15); 0.4 (criteria 12, 16) approved by the lead, 2026-12-24 (#508) |
| Item | #496 (parent #490); map `docs/feature-map.md` rows M1–M10, slice S9 |

Prefixes:

| Prefix | Source |
|---|---|
| `KI:` | IDEA plugin `github.com/j-plugins/testo-plugin` @ `24f4fb0`, `src/main/kotlin/com/github/xepozz/testo/infection/` |
| `K:` | the same repo, `src/main/kotlin/com/github/xepozz/testo/` |
| `PS:` | the same repo, `src/phpstorm/kotlin/com/github/xepozz/testo/phpstorm/` |
| `KT:` | the same repo, `src/test/kotlin/com/github/xepozz/testo/infection/`; fixtures `src/test/testData/infection/` |
| `B:` | the same repo, `src/main/resources/messages/TestoBundle.properties` |
| `BI:` | Testo `github.com/php-testo/testo` @ `87e0b160`, `bridge/infection/` |
| `IV:` | Infection 0.35.12 as installed in Testo's `vendor-bin/infection` (`github.com/infection/infection` 0.35.12, not pinned by a commit) |
| `V:` | this extension, `main` @ `5093f25` |
| `S5:`, `S6:`, `S7:` | `docs/specs/s5-reports.md` v0.4, `s6-coverage.md` v0.3 (approved), `s7-run-history.md` v0.4 (draft, this item) |

## Goal

The user mutates a passing coverage run with Infection without running the tests again, follows the mutants live, reads the score, inspects and reruns each mutant, applies, reverts or ignores it, sees escaped mutants in the editor, and finds past mutation runs with the Testo run they belong to.

## Scope

**In scope:** the «Mutation» profile; Mutate a finished run, a file or a folder; readiness; the Infection command and settings; progress, stop, `mutations.log` and the score; the «Mutations» view with a run picker, pin, grouping, filters, summary and details; Rerun, Rerun Escaped, Rerun Mutation Testing, Apply, Revert, Ignore, Tests, Copy ID, Edit Source; editor marks; the HTML report; MSI per file; mutation history inside the S7 archive; Repeat Run of a mutation run.

**Out of scope, kept for later (not dropped):** the MSI column and «Mutate Selected» in the coverage view (map V4, M9; Q5); the live ring widget of IDEA's Mutation cell over a run (`KI:TestoMutationCell.kt:58-64,249`), whose actions move to the panel title (criterion 2); a pcntl/posix check, which IDEA leaves to the PHP plugin (`README.md:68-76` of the IDEA repo, no code).

## Assumptions

1. **Infection runs only on a passing archived run.** With `--skip-initial-tests` it trusts the coverage-xml and JUnit reports (`KI:TestoInfectionReports.kt:34-43`). S5 and S6 write them per process (`S5:` criterion 2; `S6:` criterion 2); S7 records exit codes, `cancelled`, `endedAt` and the profile id (`S7:` criteria 2, 3).
2. **The adapter `testo/bridge-infection` is the user's**: `--test-framework=testo`, Infection 0.33 or later (`BI:composer.json:28-30`; `BI:README.md:30`).
3. **VS Code limits**: profiles are Run, Debug and Coverage only (`index.d.ts:18093-18106`); a gutter icon belongs to its decoration type and has no click event (`index.d.ts:1096,1103`); the diff editor cannot start numbering at an offset (`index.d.ts:674-691`).
4. **A folder often gets two Testo processes**: whole files and filtered tests are separate processes (`V:src/testo/commandLine.ts:61-65`), and a long selection splits further. Infection takes one coverage folder, so one mutation run belongs to one process `p<N>` (Q2).

## Current state

- **Nothing for mutation, Infection or MSI** on `V:` or the panel branch; `V:src/extension.ts:26` registers only a Run profile.
- **IDEA start**: Run with Mutation is a coverage run with coverage-xml and JUnit forced on, then Infection once archived and ready (`PS:coverage/TestoMutationProgramRunner.kt:16-21`; `KI:TestoMutationService.kt:122-137`); also from a run's Mutation cell, the editor, the project tree and the Coverage view, on the run whose coverage is shown (`KI:TestoMutationCell.kt:58-64`; `K:coverage/TestoCoverageMutation.kt:40-48,89-93`). Messages `B:175-179`.
- **IDEA command** (`KI:TestoInfectionArguments.kt:44-107`), binary order (`:110-129`), settings with empty defaults (`PS:tests/run/TestoRunnerSettings.kt:55-82`); work folder with a coverage copy (`KI:TestoInfectionCommand.kt:12-44`; `KI:TestoInfectionReports.kt:53-96`).
- **IDEA progress**: TeamCity stream with byte offsets and «Mutation result:» lines (`KI:TestoMutationStream.kt:46-139`); `mutations.log` diffs (`KI:TestoMutationTextLog.kt:11-92`); MSI floored (`KI:TestoMutationModel.kt:107-120`); notifications `B:182-189`; a stop that cannot be confirmed keeps the run (`KI:TestoMutationModel.kt:381-385`; `B:300-302`).
- **IDEA Mutations window**: tabs, a new run always selected, pin keeps a tab from being replaced (`KI:TestoMutationToolWindow.kt:51-63`); grouping, filters, rows, summary, details, changed flag (`KI:TestoMutationPanel.kt:130-674`).
- **IDEA actions**: Rerun units (`KI:TestoMutationService.kt:273-348,536-539`), Rerun Mutation Testing and Stop (`KI:TestoMutationActions.kt:52-60,122-130`), Apply/Revert (`KI:TestoMutationApply.kt:18-79`), Ignore (`KI:TestoMutationIgnore.kt:25-79`), Tests, Copy ID (`KI:TestoMutationActions.kt:183-190,321-381`), report Copy Path (`:141-143`); editor marks with an on/off switch (`KI:TestoMutationEditorMarks.kt:66-71,130-306`).
- **IDEA history**: `<testo run>/infection/<ms>/`, 5 per Testo run; a busy mutation run blocks deletion of its Testo run, and deletion drops its marks and tabs (`KI:TestoMutationArchive.kt:39-58,152-215`; `K:runs/TestoRunStore.kt:165-194`).

## Acceptance criteria

### Start and readiness (M1, M2)

1. When the user runs tests with the «Mutation» profile (Q1), the extension shall first plan the processes; if a workspace folder would get more than one, it shall show «Mutation testing needs a selection that runs as one Testo process per workspace folder.» and run nothing (Q2); otherwise it shall run them as a coverage run with its own `--coverage-xml=<run folder>/p<N>/coverage-xml` and `--log-junit=<run folder>/p<N>/junit.xml` added whatever the report settings and `testo.runnerOptions` say, those winning over the user's (Q8; `S5:` criterion 3), record profile id `mutation` (`S7:` criterion 2), and once the run is complete start one mutation run per process.
2. While the panel or a history row shows a complete run, it shall offer «Mutate» (one mutation run per process; refused with criterion 1's message when a folder had more than one process), «Mutation Runs…» (criterion 15, this run's) and, once one exists, «Open Mutation Report»; the editor and Explorer menus shall offer «Mutate <name>» for a file or folder covered by the process of its workspace folder in the source run of Q7, hidden otherwise and disabled while that run is busy, with the filter of `K:coverage/TestoCoverageMutation.kt:47-48` (none for a folder that holds all the coverage).
3. If a process is not complete, was cancelled, has a non-zero exit code or lacks a written `p<N>/coverage-xml/index.xml` or `p<N>/junit.xml`, then the extension shall not start for it and show «Mutation testing: <run label>» with the hint of `B:175-178` as its text (`KI:TestoMutationService.kt:134`); after a cancelled Mutation-profile run it shall show nothing.
4. If none of `<testo dir>/infection`, `vendor/bin/infection`, `tools/infection/vendor/bin/infection`, `infection.phar`, `tools/infection.phar` exists, then the extension shall show the error of `B:179` with the paths tried.
5. While a mutation run of a process is in progress, a second start on it shall show that run in the Mutations view instead.

### Command, stop and settings (M3)

6. When mutation testing starts, the extension shall copy the reports into `<run folder>/p<N>/infection/<ms>/coverage/` (coverage-xml without eval'd-code, empty and unreadable entries), run `<testo.php> <infection>` in the process's working directory with the arguments of `KI:TestoInfectionArguments.kt:44-87` in that order, and delete the copy once Infection has exited, for a rerun too (Infection reads it while it mutates, `IV:src/TestFramework/Coverage/XmlReport/SourceFileInfoProvider.php:75-95`; `KI:TestoMutationService.kt:190,397-414`).
7. The scope shall follow `testo.infection.scope`: `covered` (default; with `withUncovered`, a `--filter` of the covered files joined by commas, dropped above 8000 characters), `git-lines` (`--git-diff-lines`, plus `--git-diff-base` when set) or `all`; a path filter of criterion 2 shall be `pathFilter` (`KI:TestoInfectionArguments.kt:97-107`).
8. When a `testo.infection.*` setting (Q3) holds a value outside its type or choices, the extension shall use its default: `scope` `covered`, `threads` `""`, booleans false, strings empty, `options` `[]`.
9. When the user stops a mutation run (the progress's cancel or Stop in the view), the extension shall end Infection and its child processes; if it cannot confirm they ended, it shall keep the run and its temporary files, show `B:300`, refuse reruns of it (`KI:TestoMutationService.kt:276-277`), and after a restart restore that state with `B:301`, warning with `B:302` before a new start on the same process.

### Progress and score (M4)

10. While Infection runs, the extension shall parse its TeamCity stream into files and mutants with mutator, hash, byte range and status from «Mutation result:» (else escaped on `testFailed`, skipped on `testIgnored`, killed on `testFinished`), and show progress «Mutation testing: <title>» with «<d> of <t> mutants» (`B:190-191`).
11. When Infection exits, the extension shall read `mutations.log` diffs by hash, compute MSI and covered MSI as `KI:TestoMutationModel.kt:107-120`, and show «MSI n%, k escaped of t mutants» (`B:183`), «Stopped» for a stopped run (`B:184`), «–» for no score, with «Show Mutations» (`B:189`) and, when `report.html` exists, «Open the Mutation Report» (`B:180`).
12. If Infection exits non-zero with no mutant and was not stopped, then the extension shall show «Infection exited with code N before mutating anything.» (`B:185`), keep the run out of the history, and show its output in the view with `B:199-200`, B:200 adapted to «Show Output opens it.»: VS Code has no output pane under the view (0.4).

### Mutations view (M5, M9)

13. While a mutation run is shown, the view «Mutations» in its own container (`mutation.svg`) shall group by file, mutator or status (title toggle, default file, kept per workspace) and sort as `KI:TestoMutationPanel.kt:488-501`. A group row shows its escaped count (not under status grouping) and total; a file row shows its escaped count, «done of total» and «changed since the run» (`KI:TestoMutationPanel.kt:526-541,560`), plus this run's MSI of the file `msi% (defeated/considered)` in place of the coverage view's column (M9); a mutant row is titled by the grouping (mutator, file, or «mutator · file»), shows its status label or «prev → now» (`B:227`), «line N», «applied», and «changed since the run» outside file grouping (`KI:TestoMutationPanel.kt:558-598`).
14. The view message shall be `B:197`, or `B:198` before any score; «Show Only Escaped» keeps escaped, formerly escaped and rerunning mutants; «Filter by Mutator» narrows to the chosen mutators.
15. When a new mutation run starts, the view shall show it; «Pin» marks the shown run, and «Select Mutation Run…» lists pinned runs first, then the archived runs newest first, each with its Testo run's label, verdict, «MSI n%» or «Mutants d/t», «N escaped» and elapsed time.
16. When a mutant is selected, the extension shall open a diff of its original and mutated code (Q4) and its tooltip shall hold status, «Before the rerun», Mutation ID, time, Killed by and Covered by (`B:203-207`; Killed by from the mutant's output as `KI:TestoMutantTests.kt` reads it; Covered by needs the coverage-xml index and comes with slice S9.3, 0.4); «Show Output» opens its output as a read-only document; «Edit Source» (context menu and inline action; a tree item has one command, `index.d.ts:12281`) opens the file at the mutant.
17. When a file of the run is unsaved, or its SHA-256 differs from the one in `mutation.json`, the extension shall mark it «changed since the run», checked 300 ms after a change (`KI:TestoMutationPanel.kt:205-206`).

### Actions (M6)

18. When the user reruns finished mutants (or «Rerun Escaped»), the extension shall run one Infection process per mutant with `--filter=<file> --id=<hash>`, or one per file with `--filter=<pathFilter>` when all of the file's mutants, two or more, are chosen and the scope is not `git-lines` without a path filter (`KI:TestoMutationService.kt:296,536-539`), into `…/reruns/<ms>/` without HTML; it shall stop at the first failure, keep earlier statuses, and show `B:193`, `B:195` or `B:194`.
19. When the user chooses «Rerun Mutation Testing», the extension shall start a new mutation run of the same process with the current settings (`KI:TestoMutationActions.kt:52-60`).
20. When the user applies or reverts a mutant whose snippet is found exactly at its first line of a workspace file, the extension shall replace it with one undoable `WorkspaceEdit` and reveal the line; otherwise the action shall not be offered.
21. When the user ignores a mutant where Apply is possible, the extension shall insert `<indent>// @infection-ignore-all` above the statement or member that tree-sitter-php finds at its first line, unless a comment above it already holds the annotation (`KI:TestoMutationIgnore.kt:50-71`).
22. When the user opens «Tests» of a mutant, the extension shall list Killed By and Covered By tests that open their declaration and «Run Covering Tests (N)» that runs them in Test Explorer, or «No Tests Known for This Mutant» (`B:216-219`); «Copy Mutation ID» copies the chosen hashes one per line.

### Editor marks (M7)

23. While «Show Mutants in Editor» is on (default) and a mutation run is shown (else the latest), each unchanged saved file shall get one gutter icon per start line with the worst status by `KI:TestoMutationEditorMarks.kt:295-306`, leaving out the statuses the user hid in that command's per-status toggles, kept across sessions (`:73-78`); escaped code shall get a wavy underline `#E05555` (light) / `#C75450` (dark) and the same overview-ruler colour.
24. When the user hovers a marked line, the extension shall show «Mutants on Line N» (`B:264`) with each mutant as a link that reveals it, «Rerun These Mutants (N)», and for one mutant Apply and Ignore; the same actions shall be Code Actions on that line.

### Report, history and the run archive (M8, M10)

25. When the user opens the Mutation report, the extension shall blank `<a href="/">Back</a>` in its first 4096 bytes and open it in a webview tab with `S5:` criterion 10's CSP plus `https://cdn.jsdelivr.net` in `script-src` (Q6), or in the browser as `testo.reports.openIn` says; «Copy Path» copies its path.
26. When a mutation run ends, the extension shall archive it in `<run folder>/p<N>/infection/<ms>/`: `stream.log` with the command first, `mutations.log`, `reruns/`, and `mutation.json` written atomically with the fields of `KI:TestoMutationArchive.kt:152-172` (title, times, exit code, stop state, counts, MSI, local paths, file fingerprints, per-file scores); it shall keep the newest 5 per process and rebuild an archived run by feeding `stream.log` to the same parser and applying `mutations.log`, then the same for each rerun in order (`KI:TestoMutationArchive.kt:316-317,344`).
27. While a mutation run of a Testo run is in progress, S7's retention and Clear shall treat that Testo run as in progress (Clear sets it `discard`), and S7 criterion 10 shall not delete it (`S7:` v0.5 criteria 7, 9, 10); when S7 deletes a Testo run, the view and the marks shall drop its mutation runs (`K:runs/TestoRunStore.kt:165-194`).
28. When the user chooses Repeat Run on a run with profile id `mutation` (`S7:` criterion 17), the extension shall start the Mutation profile with the recorded request.

## Changes

| Module | Change |
|---|---|
| `package.json` | Profile «Mutation»; view container and view `testo.mutations`; commands and menus of criteria 2, 13–16, 18–25; settings `testo.infection.*` (resource). |
| new `src/testo/infection/` | No `vscode`: readiness, binary search, arguments, `pathFilter`, coverage copy, stream and `mutations.log` parsers, model, MSI and merged scores, rerun units, apply and ignore edits (tree-sitter-php from `src/discovery/`), archive (criteria 1, 3–8, 10–12, 17–21, 26). |
| new `src/vscode/mutation/` | Profile, process tree stop, progress, tree view, diff and output documents, decorations, hover, code actions, report tab: thin adapters. |
| `src/vscode/testRunner.ts`, `src/testo/commandLine.ts` | A planning call before the run; a profile option that forces `--coverage-xml` and `--log-junit` (criterion 1). |
| `S5:`, `S7:` | The Mutation report's CSP (criterion 25); the busy guard and deletion hook in S7 retention (criterion 27); history rows of profile `mutation` and «Mutate» on a row (criteria 2, 28). |

## Risks

- **Infection is not pinned**: option names come from 0.35.12 (`IV:src/Command/RunCommand.php:86-149`); the adapter needs 0.33 or later.
- **Byte offsets** are UTF-8 bytes, not UTF-16 positions (`KI:TestoMutationModel.kt:403-418`).
- **The CDN** makes the report blank offline, as in IDEA.
- **Stopping a process tree** differs by OS (a process group on Unix, the tree on Windows).

## Open questions

1. **«Mutation» as a Coverage-kind profile?** Recommended: yes. It fills the coverage view from the same run, as IDEA's mutation runner extends the coverage runner. Why it matters: criterion 1, where the profile shows.
2. **Refuse a selection that needs more than one process per folder, before running?** Recommended: yes; the alternative, widening the selection to whole folders, mutates code the user did not choose. Infection takes one coverage folder; merging coverage-xml sets is not in IDEA. Why it matters: criterion 1 and the runner.
3. **Infection options as `testo.infection.*` settings** (`scope`, `gitDiffBase`, `threads`, `onlyCoveringTestCases`, `withUncovered`, `timeoutsAsEscaped`, `mutators`, `staticAnalysisTool`, `options`), with «Mutation Options…» in the view title opening them? Recommended: yes; VS Code has no run configuration. Why it matters: criteria 6–8.
4. **The diff: the whole file against the file with the snippet replaced, or the snippet alone?** Recommended: the whole file while it is unchanged since the run, so line numbers are real; the snippet alone, with «from line N» in the title, once it changed. Why it matters: criterion 16 (assumption 3).
5. **MSI column and «Mutate Selected» in the coverage view «later» with map V4?** Recommended: yes; the native view takes no column, and whether it takes extension menu items is not verified. Why it matters: scope, map rows M1 and M9.
6. **Allow the jsDelivr CDN in the Mutation report tab only?** Recommended: yes; Infection's report loads its script there and keeps its data in an inline script (`IV:src/Reporter/Html/HtmlFileReporter.php:60-71`). Why it matters: criterion 25 and `S5:` criterion 10.
7. **Which run does «Mutate <file>» use?** IDEA uses the run whose coverage is shown; VS Code exposes no such run (`index.d.ts:18215,18238` give only per-file callbacks). Recommended: the newest complete run of the file's workspace folder, profile `coverage` or `mutation`, whose one process passes criterion 3; with none, criterion 3's message. Why it matters: criterion 2.
8. **The user's own `--log-junit` or `--coverage-xml` in `testo.runnerOptions` under the Mutation profile?** Recommended: the extension's `p<N>` flags win, so criterion 3 always knows where the reports are. Why it matters: criteria 1, 3 and `S5:` criterion 3.

## Test plan

| Criteria | Test |
|---|---|
| 1, 3, 4 | Unit (`test/unit/infection/readiness.test.ts`), from `KT:TestoInfectionTest.kt:174,191`: each missing case, a plan with two processes, binary order. |
| 6–8 | Unit, from `KT:TestoInfectionTest.kt:20-109,121-167,219-274`: argument lists, `pathFilter`, filter limit, covered files, eval entries, settings defaults. |
| 9 | Unit with a fake process: the tree is ended; an unconfirmed stop keeps the run. Stand check on Linux and Windows with `--threads=4`. |
| 10–12 | Unit, fixtures `retry.teamcity.txt` and `retry.mutations.log`: counts and hash from `KT:TestoMutationStreamTest.kt:24-79`, diffs from `KT:TestoMutationTextLogTest.kt:17-99`; notification texts; a failed run from `KT:TestoInfectionTest.kt:329,339,359,373`. |
| 13–17 | Unit: rows per grouping, group counts, sort, filters, summary before and after a score, picker rows and pin; changed flag with an unsaved file from `KT:TestoMutationPanelPsiTest.kt:12,34,60,99`. Extension test: the view shows the fixture run; a selected mutant opens a diff; tooltip and output document. |
| 18–22 | Unit, from `KT:TestoInfectionTest.kt:307` and the Apply/Ignore PSI cases: rerun units (all, some, git-lines), apply and revert edits, ignore insertion and an existing annotation, not offered when the snippet moved; Tests rows; copied IDs. |
| 23, 24 | Unit, from `KT:TestoMutationEditorMarksPsiTest.kt:17`: worst status per line, hidden statuses, the switch, changed files unmarked. Extension test: decorations, hover and code actions on the fixture. |
| 25 | Unit: the Back link removed within 4096 bytes. Extension test: the tab's CSP. |
| 26–28 | Unit (`KT:TestoMutationArchiveTest.kt` cases): archive round-trip with `mutations.log`, keep 5 per process, replay equals live, busy guard in prune and Clear and deletion dropping the run (`KT:TestoMutationEditorMarksPsiTest.kt:72,119`); Repeat Run of profile `mutation`. |
| 2, 5 | Stand check with Infection and `testo/bridge-infection` on `V:test/fixtures/workspace`: Mutate from the panel and a file, a second start. |

## Task slices (build order)

| # | Slice | Criteria | Needs |
|---|---|---|---|
| S9.1 | Readiness, command, process and stop, parsers, score, archive and the S7 ties (without the view parts of 9, 11, 12) | 3, 4, 6–12, 26, 27 | S6, S7.2; Q3, Q8 |
| S9.2 | Mutations view with Stop, «Show Mutations», failed-run output; details, run picker, pin, changed flag | 9, 11, 12 (view parts), 13–17 | S9.1; Q4 |
| S9.3 | Mutation profile, «Mutate» on a run, a second start, Repeat Run, Covered by; with #556, the live run in the picker and a deleted Testo run leaving the view | 1, 2 (run actions), 5, 15 (the live run), 16 (Covered by), 27 (S7 deletes a run), 28 | S9.2, S7.2, S4.1; Q1, Q2 |
| S9.4 | Rerun, Rerun Mutation Testing, Apply, Revert, Ignore, Tests, Copy ID | 18–22 | S9.2 |
| S9.5 | Editor marks, hover, code actions | 23, 24 | S9.2 |
| S9.6 | Mutate File / Folder, the report tab | 2 (files), 25 | S9.3; Q5–Q7 |
