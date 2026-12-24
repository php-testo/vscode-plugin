# Spec S7: run history and replay

| | |
|---|---|
| Version | 0.9 (the history lens matches `<key>@<kind>` for any kind; a run's end also spares the run the panel shows) |
| Date | 2026-12-24 |
| Status | Approved |
| Approved by | the lead, under the person's delegation, 2026-12-23 (#496, note rev 15); 0.6 approved by the lead, 2026-12-24 (#506); 0.7 approved by the lead, 2026-12-24 (#506); 0.8 approved by the lead, 2026-12-24 (#544); 0.9 approved by the lead, 2026-12-24 (#544) |
| Item | #496 (parent #490); map `docs/feature-map.md` rows Y1–Y6, slice S7, decision Q6 |

Prefixes:

| Prefix | Source |
|---|---|
| `K:` | IDEA plugin `github.com/j-plugins/testo-plugin` @ `24f4fb0`, `src/main/kotlin/com/github/xepozz/testo/` |
| `KT:` | the same repo, `src/test/kotlin/com/github/xepozz/testo/runs/` |
| `B:` | the same repo, `src/main/resources/messages/TestoBundle.properties` |
| `V:` | this extension, `main` @ `5093f25` |
| `S4b:` | the panel being built, branch `feat/s4-testo-panel` @ `fb7c93c` (rebased on `5093f25`) |
| `S4:`, `S5:`, `S6:` | the approved specs `docs/specs/s4-testo-panel.md` v0.2, `s5-reports.md` v0.4, `s6-coverage.md` v0.3 |

## Goal

Every run is kept on disk. The user finds past runs in a history view, replays one into the Testo panel without running anything, repeats it, keeps or locks it, moves it to another machine as a zip, and jumps from a test in the editor to the runs that contain it.

## Scope

**In scope:** recording each run into its S5 run folder; `run.json`, `output.log`, `tests.txt`; copies of reports written outside the run folder; retention with Keep, Do Not Keep and Lock; the «Testo History» view; Clear; replay into the panel; Repeat Run; export, import and reveal; run actions in the panel title; the «Show history» CodeLens; the setting `testo.history.keep`.

**Out of scope, kept for later (not dropped):**
- Compatibility with IDEA's export zip (map Q6, decided).
- Copies of `testMetadata` files: they come with the metadata tab (`K:runs/TestoRunArchiver.kt:37-42,115-136`).
- Coverage shown again on a replay, and Rerun Failed from a replay (`K:runs/TestoRunReplayProfile.kt:103-108,157-182`): «later» rows in the map (Q4).
- Repeat Run of a mutation run, and mutation history: S9 (map M10).
- Replays shown in Test Explorer (map Y4: old results would mark the items).

## Assumptions

1. **The run's events are the archive.** The panel model is built only from `RunObserver` calls, and S4's tests already feed recorded lines through them (`S4b:src/panel/model/runModel.ts:39,64-70`; `S4:179`).
2. **The panel model takes its time from an injected clock** (`S4b:src/panel/model/runModel.ts:56-57`; `S4b:src/panel/panelSession.ts:33-38`), so a replay that sets the clock to each event's recorded time shows the original timings.
3. **Events carry no run id.** One observer serves every run (`V:src/vscode/testRunner.ts:23`; `S4b:src/extension.ts:27`) and process indexes restart at 0 per run (`V:src/vscode/testRunner.ts:29`), so a recorder must belong to one run.
4. **The command line and the working directory do not reach the observer** (`V:src/vscode/testRunner.ts:136-137`).
5. **S5 writes `run.json` when the run starts** (`S5:` criterion 5), so the file's presence does not mean the run ended, unlike IDEA (`K:runs/TestoRunManifest.kt:33-35`).

## Current state

- **No archive, history, replay or lens** on `V:` or `S4b:` (searched both and the commit history).
- **IDEA archive**: one folder per run with `output.log` as JSON lines `{"s":1|2|3,"t":…}` per raw chunk, no timestamps; `run.json` v6; `tests.txt`; `reports/`; `metadata/` (`K:runs/TestoRunRecording.kt:12-15,77,84-88`; `K:runs/TestoRunManifest.kt:40-88`). Written when the process ends; a folder without `run.json` older than 24 h is deleted; a cancelled run is kept and marked (`K:runs/TestoRunArchiver.kt:48-102,90`; `K:runs/TestoRunStore.kt:138-140,201`).
- **IDEA retention**: newest 10 (5/10/20/50); Keep = auto, Do Not Keep = hidden now and deleted at the next prune, Lock = never deleted (`K:runs/TestoRunStore.kt:130-148,198-214`; `B:124-125,137-140`). Clear asks «Delete Unlocked» or «Delete All»; the run on screen becomes Do Not Keep (`K:runs/TestoRunStore.kt:158-174`; `B:115-119`).
- **IDEA history row**: «name — date   N total, k failed», newest first, kind icon, red or green as the tab's verdict, grey when cancelled, a lock overlay (`K:runs/TestoRunHistoryGroup.kt:76-83`; `K:runs/TestoRunHistoryActions.kt:128-181`; `B:109,121-123`).
- **IDEA replay**: the recorded chunks go through the same converter with no delays and `replayMode`, so nothing is recorded again; the clock and report buttons come from the manifest; the tab is «{0} (replay)» (`K:runs/TestoRunReplayProfile.kt:39-48,71-101,124-144`; `B:126`). «Repeat run» starts the archived configuration (`K:runs/TestoRunHistoryActions.kt:272-286`).
- **IDEA run actions** on each tab, live runs included: Keep / Do Not Keep / Lock, Export, Import, Reveal (`K:runs/TestoReplayGroup.kt:54-63,179-195`). Import unpacks into a staging folder, skips entries outside it, locks the run, renames clashes, then replays (`K:runs/TestoRunArchive.kt:34-51`; `K:runs/TestoRunStore.kt:68-96`).
- **IDEA lens** «Show history» on a test found in a `tests.txt`, equal or followed by `::`; popup «Runs with this test» with «Load replay» and «Repeat run»; refreshed after archive, Clear and import (`K:ui/TestoHistoryCodeVisionProvider.kt:54-58,69`; `K:tests/console/TestoHistoryIndex.kt:33-48`; `K:runs/TestoRunHistoryActions.kt:188-270`; `B:110-113`).
- **Here**: a test id is `testId` of the location, data sets as `:<attribute>:<data set>` (`V:src/testo/locationHint.ts:12-13,51-62`); data-set items exist only once reported (`V:src/vscode/testTree.ts:43-44`); «Run All» has no `include` and the request may hold `exclude` (`V:src/vscode/testRunner.ts:47-48`); the panel verdict is one of four values (`S4b:src/panel/model/runModel.ts:15,208-226`).

## Acceptance criteria

### Recording

1. When a run of any profile starts, the extension shall create one recorder for that run only, which appends one JSON line per event of that run to `<run folder>/output.log`: run start, process start (with command line and working directory), stdout line, stderr line, process failure, process exit, notice and run end, each with its fields, its process index where it has one, and the milliseconds since the run start (Q2).
2. When a run starts, the extension shall add to the `run.json` of `S5:` criterion 5: format version, the id of the profile that ran it (`run`, `debug`, `coverage`, `mutation`), label, start time, the request (`all`, included and excluded location keys, or for a run from a CodeLens of `S2:` criteria 29–31 its scope and workspace folder name, the config file relative to that folder), Testo and extension versions, and retention `auto`; the label is the first requested item's label with « and N more» for N further items, «All tests» for a run without `include`, and for a CodeLens run «Group <names>», «Suite <name>» or the config file's name; written atomically (Q6).
3. When a run ends, cancelled or not, the extension shall write into `run.json`, atomically and last, per process its workspace folder name, working directory, command line and exit code; status counts; S4's verdict for the run; written reports; `cancelled`; and `endedAt`. A run is **complete** when `endedAt` is set.
4. When a run ends, the extension shall write `tests.txt` with one line per distinct location key of the tests that started, at most 50 000 lines, and no file when there are none. A location key is the process's workspace folder name, `/`, and `testId` without coordinates with the path relative to that folder (Q5); the request of criterion 2 uses the same keys.
5. When a run ends, the extension shall copy each written report that lies outside the run folder into `<run folder>/reports/`, named after its format with `-2`, `-3` on a clash, a directory-layout report with its folder, and record the copy in `run.json`; a report already inside the run folder records its place there the same way, so an imported run finds it (0.8).
6. If writing the archive fails, then the extension shall stop recording that run, write the error once to the Testo output channel, and leave the run running.

### Retention

7. When a run ends, the extension shall delete the run folders that are complete and `discard`; incomplete ones not in progress whose run id is older than 24 hours; and complete `auto` runs beyond the newest `testo.history.keep`; never a `locked` run, a run in progress, a run with a mutation run in progress (S9), or the run of criterion 10, which takes none of the newest `testo.history.keep` places; neither the run that just ended nor the run the panel shows is deleted by that end, so a `discard` one keeps its files until a later run's end (0.8, 0.9). This replaces the deletion of `S5:` criterion 5 (Q3).
8. When the user chooses Keep, Do Not Keep or Lock on a run, the extension shall set its retention to `auto`, `discard` or `locked`, for a run in progress at its end; a `discard` run shall leave the history at once.
9. When the user runs «Clear History», the extension shall ask in a modal warning «Delete the archived Testo runs of this workspace, including the reports captured with them? The run the panel shows leaves the history but keeps its files until the next cleanup.» (`B:116-117`) with «Delete Unlocked», «Delete All» and Cancel, then delete those complete runs, except that a run in progress, with a mutation run in progress (S9) or shown in the panel becomes `discard`, and the run of criterion 10 stays.
10. While a workspace folder has complete runs of profile `coverage` or `mutation` whose `run.json` lists a report, the extension shall keep the newest of them on disk; once it is `discard` it shall leave the history, and it shall be deleted when a newer such run exists and no mutation run of it is in progress (Q7). The end of a mutation run starts no prune.

### History view

11. While the workspace has complete runs, the view «Testo History» (Q1) shall list each one that is not `discard`, newest start first: the label; the description «<date time> · N total, k failed», «N total, all passed» or «no tests», with « · locked» when locked and « · shown» for the run the panel shows (IDEA's bold row, `K:runs/TestoRunHistoryGroup.kt:80-82`); an icon for its profile id (run, debug, coverage, mutation) coloured failed for a `failure` verdict, passed for `success`, and grey for a cancelled run whatever its tests did (`KT:TestoRunHistoryPresentationTest.kt:27-29`). A click on a row replays it (`K:runs/TestoRunHistoryGroup.kt:73`).
12. When there are no complete runs, the view shall show «No archived Testo runs yet — run some tests first» (`B:109`).

### Replay and repeat

13. When the user replays a run while no run is in progress, the extension shall reveal the Testo panel, then feed the recorded events in order to the panel session only, with its clock set to each event's recorded time, and title it «<label> (replay)»; it shall start no process, create no recorder or run folder, open no report, show no report notification and change no Test Explorer item.
14. If the user replays a run while a run is in progress, then the extension shall show «Wait for the current Testo run to end before loading a replay.» and not replay it (Q8).
15. While the panel shows a replay, its report buttons shall take their reports and written state from `run.json`, the copies of criterion 5 first, never from the time rule of `S5:` criterion 7.
16. If a line of `output.log` cannot be parsed, then the replay shall skip it; if the log has no run end, the replay shall end as stopped; if `run.json` has an unknown format version, the extension shall show «This Testo run was recorded by a newer extension.» and not replay it.
17. When the user chooses «Repeat Run», the extension shall start a run of the recorded request with the profile of the recorded id, or the Run profile when that profile is not registered (`K:runs/TestoRunHistoryActions.kt:274-275`), resolving each key in the workspace folder of that name, else in the only folder; a data-set key falls back to its test; a recorded scope runs again as the same CodeLens run in the workspace folder of that name, else in the only folder; items that no longer exist are left out and named in one notice; with none left it shows «None of this run's tests exist any more.»
18. While a run started by Repeat Run is in progress, the runner shall stop it when the user cancels it in Test Results (`TestRun.token`).

### Run actions, export, import, reveal

19. While the panel shows a run, live or replayed, its title shall offer Keep, Do Not Keep and Lock with the current one checked (`K:runs/TestoReplayGroup.kt:177`), «Export Run…» (complete runs only), «Reveal in File Explorer», and for a replay «Repeat Run»; each history row shall offer «Replay», «Repeat Run» and the same; the view title «Import Run…» and «Clear History» (Q4).
20. When the user exports a complete run, the extension shall save a zip of every file of its folder, by default named `<name>-<start time in epoch ms>.zip`, where `<name>` is the label with each run of characters outside `[A-Za-z0-9._-]` replaced by `-`, trimmed of `-`, and `testo-run` when nothing is left (`K:runs/TestoRunArchive.kt:72-77`); then it shall show «Testo run exported to <path>», or «Could not export the Testo run: <reason>.» (`B:132-133`).
21. When the user imports a zip, the extension shall unpack it into a staging folder outside `runs/`, skip entries that would land outside it, check that `run.json` is complete and of a known format, then move it into `runs/` under a free name (`-2`, `-3` on a clash), set it `locked` and replay it, or show the message of criterion 14 instead while a run is in progress.
22. If the zip cannot be read, holds no complete `run.json`, or has a newer format, then the extension shall delete the staging folder and show «That archive holds no Testo run.» (`B:136`), or for a newer format the message of criterion 16.
23. When the user chooses «Reveal in File Explorer», the extension shall call `revealFileInOS` with the run's folder.

### CodeLens and settings

24. While a complete run that is not `discard` lists in `tests.txt` a key that matches a test's location key: `<key>`, `<key>::` followed by more, or `<key>@<kind>` for any kind, as criterion 4 keys a test reported with a test type (0.9: a run records a test only under a kind it was reported with); the extension shall show «Show history» above that test function, method or benchmark declaration, never above a class (`K:ui/TestoHistoryCodeVisionProvider.kt:50-52`).
25. When a run is archived, Clear or retention deletes runs, a retention changes or a run is imported, the extension shall fire `onDidChangeCodeLenses`.
26. When the user clicks the lens, the extension shall show a pick list «Runs with this test», newest first, rows as in criterion 11, each with the buttons «Load replay» (replay, then reveal the test in the panel) and «Repeat run»; with no such run left it shall show «No archived Testo run contains this test yet — run it to record one.» (`B:110`).
27. When `testo.history.keep` holds a value that is not an integer from 1 up, the extension shall use 10.

## Changes

| Module | Change |
|---|---|
| `package.json` | View `testo.history` (Q1); commands of criteria 8, 9, 13, 17, 19–23; menus in the history view and the `testo.panel` title; setting `testo.history.keep` (scope `window`, default 10). |
| new `src/testo/runArchive.ts` | No `vscode`: the recorder, event log reader, `run.json` (atomic writes), label, location keys, `tests.txt`, report copies, retention, Clear, the key index (criteria 1–12, 24, 27). |
| new `src/testo/runReplay.ts` | No `vscode`: feeds a recorded log to one target with a settable clock; request rebuild for Repeat (criteria 13, 16, 17). |
| new `src/testo/runZip.ts` | Export and staged import with the path guard; a zip dependency with no native code (criteria 20–22). |
| `src/vscode/testRunner.ts` | A recorder per run; process start passes the command line and working directory; listen to `run.token` (criteria 1, 18). |
| new `src/vscode/history.ts` | The tree view, commands, pick list and lens: a thin adapter. |
| `S4b:` panel | A clock the replay sets; the «(replay)» title; report buttons from `run.json`; reveal a test; title actions for the run on screen (criteria 13, 15, 19, 26). |
| `S5:` criterion 5 | Amended: its deletion moves to criterion 7 here; `run.json` gains the fields of criteria 2 and 3. |

## Risks

- **Large runs.** `output.log` grows with the output; IDEA sets no cap either. Retention bounds the total.
- **A replay of a run whose tests moved** shows the recorded locations; Repeat Run leaves out what no longer exists.
- **Two windows on one workspace** share the storage folder; retention in one may delete a folder the other shows. A replay already read into memory is unaffected.
- **Two runs at once** each get a recorder; the panel still shows only the latest (`S4:` assumption 1).

## Open questions

1. **Where does the history live?** Recommended: a tree view «Testo History» in the Testing sidebar. IDEA uses a popup; a view stays visible and holds per-run actions. Why it matters: criteria 11, 12, 19.
2. **Record each event's time?** Recommended: yes, ms since the run start. IDEA records none, so durations in a replay would be replay-time. Why it matters: criteria 1, 13.
3. **Retention: newest 10 by default, replacing S5's 5?** Recommended: yes, as IDEA, any whole number from 1. Why it matters: criterion 7 and an amendment to approved `S5:` criterion 5.
4. **Run actions in the panel title, live runs included; coverage replay and Rerun Failed from a replay «later»?** Recommended: yes to both. IDEA puts them on each tab (`K:runs/TestoReplayGroup.kt:54-63`); without them a run in progress cannot be kept or locked. Why it matters: criterion 19, the S4 panel's menus, two «later» map rows.
5. **Location keys as the workspace folder name plus the path relative to it?** Recommended: yes. Absolute keys give an imported run from another machine no lens and no Repeat; without the folder name two folders with the same relative path would share keys. Why it matters: criteria 2, 4, 17, 24.
6. **The label: first item plus « and N more», or «All tests»?** Recommended: yes; VS Code has no run configuration name. Why it matters: criteria 2, 11, 13, 20.
7. **The kept coverage run: neither prune nor Clear deletes it until a newer one exists?** Recommended: yes; S9 mutates against it (map M2). Why it matters: criteria 7, 9, 10.
8. **A replay while a run is in progress: refuse it?** Recommended: yes. The panel holds one run, and a replay would wipe the live run (`S4b:src/panel/panelSession.ts:41-46`). A live run that starts after a replay replaces it as usual. Why it matters: criterion 14.

## Test plan

| Criteria | Test |
|---|---|
| 1–4, 16 | Unit (`test/unit/runArchive.test.ts`), events from `test/fixtures/teamcity/*.txt`: log round-trip in order; appends after the end dropped; two interleaved runs give two folders; label cases; keys relative, deduplicated, coordinates removed; `run.json` before and after the end; malformed line, no run end, newer version. |
| 5, 6 | Unit on a temporary directory: a report outside the folder, a directory report, a name clash; a write error stops recording only. |
| 7–10, 27 | Unit with a fixed clock: discard, locked, in progress, kept coverage run before and after a newer one and outside the newest `keep`, incomplete folder before and after 24 h, keep 5 and 10, Clear in both modes, invalid settings. |
| 11, 12 | Unit (`test/unit/historyRows.test.ts`), cases from `KT:TestoRunHistoryPresentationTest.kt:13-58`: kind, each verdict, a cancelled run with failures grey, summaries, locked, shown. |
| 13–15 | Unit (`test/unit/runReplay.test.ts`): a replay into `RunModel` equals the live model from the same events and clock; it calls no recorder factory, report opener or notifier; refused while a run is in progress; buttons from `run.json`. Stand check: the panel matches the original, Test Explorer unchanged. |
| 17, 18 | Unit: request rebuilt from keys, folder by name and single folder, an unregistered profile kind falls back to Run, data-set fallback, a deleted item, none left. Extension test: cancel a repeated run from Test Results. |
| 19, 23 | Extension test: the menus are present, the current retention checked, a row click replays; Reveal calls `revealFileInOS` with the run folder. |
| 20–22 | Unit (`test/unit/runZip.test.ts`), cases from `KT:TestoRunArchiveTest.kt:24,46,85,91`: round-trip, entry outside the target, export names (`All-tests-unit-db-1700000000000`, a label with no allowed character), the export messages, a truncated zip, an import while a run is in progress, no run, newer format, a clash; nothing left in `runs/` after a failure. |
| 24–26 | Unit: lens positions from the key index, two folders with the same relative path, no lens on a class, `::` prefix, discard ignored, refresh events; pick list rows and the empty message. |

## Task slices (build order)

| # | Slice | Criteria | Needs |
|---|---|---|---|
| S7.1 | Recorder, `run.json`, `tests.txt`, report copies, automatic retention | 1–7, 10, 27 | S5.1; Q2, Q3, Q5–Q7 |
| S7.2 | History view, Keep / Do Not Keep / Lock, Clear, replay, Repeat Run, panel run actions | 8, 9, 11–19 (without the Export, Import and Reveal entries of 19) | S7.1; S4.1; Q1, Q4, Q8 |
| S7.3 | Export, import, reveal, and their entries of criterion 19 | 19 (those entries), 20–23 | S7.2 |
| S7.4 | «Show history» lens | 24–26 | S7.2 |
