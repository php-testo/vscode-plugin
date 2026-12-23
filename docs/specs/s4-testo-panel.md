# Spec S4: the Testo panel (summary, per-run tree, output tabs)

| | |
|---|---|
| Version | 0.4 |
| Date | 2026-12-23 |
| Status | Approved |
| Approved by | the lead `vscode-plugin-lid`, under the person's delegation in #483, on 2026-12-23: «S4 v0.2 … approved as written» (#487); v0.3 adds criterion 8a, approved by the lead on 2026-12-23 in #493; v0.4 opens a data set at its own line (criterion 20), the lead's decision of 2026-12-23 |
| Item | #487 (parent #483); map: `docs/feature-map.md` rows R2, R4, R6, C1–C4, C6, C7, C9, C10; C11 is a check only |

Prefixes:

| Prefix | Location |
|---|---|
| `P:` | IDEA plugin repo root `github.com/j-plugins/testo-plugin` @ `24f4fb0` |
| `K:` | `P:src/main/kotlin/com/github/xepozz/testo/` |
| `B:` | `P:src/main/resources/messages/TestoBundle.properties` |
| `T:` | Testo `github.com/php-testo/testo` @ `87e0b160` |
| `D:` | docs repo root `github.com/php-testo/php-testo.github.io` @ `552ddbb` |
| `M:` | `D:.vitepress/theme/ide/` |
| `V:` | this extension, branch `feat/skeleton` @ `bfc99b6` (#485, not yet on `main`) |

## Goal

After a run, a VS Code user sees the run the way the IDEA plugin shows it: the 8 Testo statuses with their own icons, counters that filter, the run time split into phases, and the output of each test split into its Testo channels. The Test Explorer cannot show any of this: it has no per-item icons and no output tabs (map R2, C2).

## Scope

**In scope:** a webview view **Testo** in the bottom panel with the summary row, the per-run tree, the output tabs (Output, All, channels) with cards, the level picker, channel flags, channel icons, stack folding and file links; the run-model changes in the extension host that all of this needs.

**Out of scope:**

| Item | Where it goes |
|---|---|
| Metadata tab | S4b |
| Report button | S5 |
| History and replay; runs before the latest | S7 |
| Rerun, Stop and debug buttons | VS Code has them in the Test Explorer |
| Show Passed / Show Ignored toggles (map R5) | not planned (Q2) |
| Highlighting by channel extension, Markdown/HTML previews, file-type channel icons (map C5, first step of C7) | S4c (Q3) |
| IDEA chrome: header tab, console strip, More menu (`M:IdeRun.vue:411-431,524`; `M:IdeChannels.vue:83-90`) | not copied |

## Assumptions

1. The panel shows the latest run started from this window.
2. The panel reads the same TeamCity stream as the Test Explorer run, through one run model in the extension host; no second process.
3. The webview is plain TypeScript with `@vscode/codicons` and `@vscode-elements/elements` (map §3 Q7, decided).
4. Status SVGs, light and `*_dark`, are copied from `P:src/main/resources/icons/status/` (BSD-3, same holder as this repo).
5. Testo @ `87e0b160` sends `channel`, `level` and `time` on output, never `icon=` or `color=` (`T:core/Output/Teamcity/Teamcity/TeamcityLogger.php:309-313`); the hint steps of criteria 40 and 41 are for later Testo versions.

## Current state

- **Processes per run.** One `TestRun` starts one Testo process per workspace folder and per argument list; whole files and filtered targets go to separate processes (`V:src/vscode/testRunner.ts:23-34,88-93`; `V:src/testo/commandLine.ts:55-58`). Each process has its own root node `0` (`T:core/Output/Teamcity/Teamcity/Formatter.php:32`) and its own exit code.
- **Events.** `RunReader.readLine` turns a line into `started`, `passed`, `failed`, `skipped`, `output`, `problem` and `tooOld` (`V:src/testo/runReader.ts:6-39,69-76`). `output` keeps only `nodeId` and `text`; `channel`, `level` and the flags are dropped (`:35,91-95`).
- **Statuses.** Cancelled is folded into `skipped` (`:34,137-139`); flaky and risky are a `note` on `passed` (`:17-23,140-143`).
- **Not read:** `testCount`, the `testSuiteFinished` status, `assertions`, `duration`, the time marks.
- **Unfinished tests** get no event: an outcome comes only on `testFinished` (`:102-103,125-145`).
- **Stop** kills the process; `close` then reports the exit code `null` (`V:src/vscode/testRunner.ts:106,117`).
- **Errors before a run:** Testo not found returns before any process (`V:src/vscode/testRunner.ts:82-87`); a failed spawn writes one line (`:114-116`).
- **The too-old gate** does not cover `testStdOut`/`testStdErr` (`V:src/testo/runReader.ts:46-53`); the IDEA gate covers every node message (`K:tests/console/TestoProtocolGate.kt:40-45`).
- **Views.** The activity-bar container `testo` holds the tree view `testo.actions` (`V:package.json:34-53`); no panel container, no webview. The build has one Node bundle (`V:esbuild.mjs:12-21`).

## Acceptance criteria

Each criterion maps to a test in the test plan by its number. «The panel» is the Testo webview view; «the model» is the run model in the extension host.

### Run and summary row

1. When a run starts, the panel shall clear the previous run, release any pressed counter and select nothing (`K:tests/console/TestoProgressAction.kt:129-134`).
2. When the first test of a run starts and the panel's view has been resolved, the extension shall call `WebviewView.show(true)` (Q5).
3. While a run is in progress, the panel shall show a ring filled `finished/total`, indeterminate while the total is 0, where total = max(sum of `testCount`, started, finished) (`K:tests/console/TestoStatusStore.kt:84-90`).
4. While a run is in progress, the panel shall show the text `{finished}/{total} total`, or `{finished} total` while the total is 0 (`B:36-37`).
5. If a run spans more than one Testo process, then the model shall prefix each node id with its process index and map each process's parent id `0` onto the run root, or, while the run spans more than one workspace folder, onto that folder's group node; a folder group shows the worst status of its children in the order aborted > error > failed > cancelled > risky > flaky > skipped > passed (Q4).
6. When a run ends, the panel shall replace the ring with the verdict icon of the first row that applies (`K:tests/console/TestoProgressAction.kt:176-204`), where «stopped» means the run's cancellation token fired and «exit code» means the exit codes of all its processes:

   | Condition | Verdict |
   |---|---|
   | stopped, a test failed, errored or aborted | `failureCancelled` |
   | stopped | `successCancelled` |
   | a folder's Testo was not found, a process failed to spawn, or no process ran | `failure` |
   | an exit code is known and not 0 | `failure` |
   | all exit codes known and 0 | `success` |
   | a test failed, errored or aborted | `failure` |
   | otherwise | `success` |
7. If Testo is not found in a folder or a process fails to spawn, then the panel shall show the error text in the Output tab (the verdict comes from criterion 6's third row).
8. When a run is stopped, the model shall mark every unfinished test `cancelled` and recount the counters from the tree. This follows the mockup (`M:IdeRun.vue:171,191`); the IDEA code recounts too (`K:tests/console/TestoStatusStore.kt:91-104`) but never assigns `cancelled` (`K:tests/console/TestoTestStatus.kt:47-53`), so a stopped run without a real failure gets `successCancelled` here.
8a. When a run ends without a stop while tests are unfinished (a PHP fatal error, `exit()` in a test, a killed process), the model shall mark each of them `aborted` and recount the counters from the tree; the verdict is then `failure` (criterion 6). IDEA never assigns `aborted` itself (`K:tests/console/TestoTestStatus.kt:29,35,40-41`).
9. The panel shall show one counter `{n} {status}` per Testo status with a count above 0, in the order passed, failed, error, risky, flaky, skipped, cancelled, aborted, with its status icon (`K:tests/console/TestoTestStatus.kt:22-29`; `B:27-35`).
10. When the user clicks a counter, the panel shall show in the tree only the tests with that status and the groups that hold them, and mark the counter pressed (`K:tests/console/TestoProgressAction.kt:207-262`).
10a. While a counter is pressed, the panel shall build the output tabs of a selected group or of the whole run from the tests with that status only (Q1; `D:docs/guide/ide-plugin.md:43`; the IDEA code does not, `K:tests/console/TestoChannelsUi.kt:363-364`).
11. When the user clicks the pressed counter or the total, the panel shall show the whole tree (`K:tests/console/TestoProgressAction.kt:207-210,482`).
12. The time cell shall read `%.2f sec` under 60 s, otherwise `%d min %02d sec` (`:550-635`).
13. When the user hovers the time cell, the panel shall show a tooltip with these lines, in order, each only under its condition (`K:tests/console/TestoProgressAction.kt:550-570`; `K:tests/console/TestoRunTimings.kt:15-34,111-126`; `B:41-47`):

    | Line | Value | Shown when |
    |---|---|---|
    | Total (bold) | first process start → last process end | always |
    | Startup | start → first `testStarted` | > 0 |
    | Tests | first `testStarted` → last test event | > 0 |
    | Tests, summed | sum of each test's last `duration` | summed > 0 and (factor unknown, or factor ≥ 1.05, or ≤ 1/1.05) |
    | Concurrency boost (bold) | `≥{factor}x`, `%.1f`; factor = summed / Tests | summed > 0 and factor ≥ 1.05 |
    | Post-processing | last test event → end | > 0 (`:573-575`) |
14. When the user hovers the total, the panel shall show `{f} of {t} tests finished. Click to show the whole tree`, with `, {a} assertions` after `finished` when any `assertions` attribute arrived, `a` being their sum (`B:38-39`; `K:tests/console/TestoStatusStore.kt:71-78`).

### Tree

15. When a node message arrives, the model shall place the node under its `parentNodeId`, never by arrival order; the root is «Test Results» (`P:CHANGELOG.md:296-297`).
16. If a node's `parentNodeId` is not known yet, then the model shall place it under the root and move it when the parent arrives (not found in IDEA; chosen here).
17. Each node shall show the icon of its Testo status; a group shows its `testSuiteFinished` status; the root shows the verdict of criterion 6; a running node shows the `loading~spin` codicon (`K:tests/console/TestoTestTreeDecorator.kt:82-151`).
18. Each finished node shall show its duration `N ms` at the right; a group shows the sum of its children (`M:IdeRun.vue:178-190`).
19. When the user hovers a node that has a description, the panel shall show it as a tooltip (`K:tests/console/TestoTestTreeDecorator.kt:98-102`).
20. When the user double-clicks a node or presses Enter on it, the webview shall post the node id, and the extension shall open the range of the discovered `TestItem` that matches the node's `locationHint`, or the hint's file at the top when no item matches; a data set opens at the range of its own discovered item (its `yield` or data attribute), not at its method; a hint carries no line (`T:core/Output/Teamcity/Teamcity/Formatter.php:573-581`; `V:src/vscode/testTree.ts:29-55`).
21. When the user clicks Expand All or Collapse All in the view title, the panel shall expand or collapse the selected subtrees, or the whole tree when nothing is selected; Collapse All keeps the root's children visible (`K:tests/console/TestoTreeToolbarActions.kt:37-53,78-94`).
22. The tree shall move the selection with the arrow keys and carry `role="tree"`, `role="treeitem"` and `aria-expanded`; counters shall be buttons with `aria-pressed`.

### Output tabs

23. While no node is selected, the panel shall show the Output tab of the whole run (`K:tests/console/TestoChannelsUi.kt:271-274`).
24. When the user selects a group, the panel shall build the tabs Output, All, then one tab per channel with a visible message among its leaves, in first-appearance order; stdout is one of these channels (`K:tests/console/TestoChannelsUi.kt:276-299`).
25. When the user selects a leaf, the panel shall build the tabs Output and All, then one tab per channel of that test with a visible message (`:303-323`; the key falls back to the test name, `K:tests/console/ChannelOutputStore.kt:69-71`, so All is always built).
26. When the tabs are rebuilt, the panel shall open the tab with the previous title if it exists, otherwise Output (`:299,323,367-370`).
27. When a channel first writes a visible message while its node's tabs are shown, the panel shall add its tab (`K:tests/console/NewChannelDetector.kt:15-18`; `P:CHANGELOG.md:106-107`).
28. The Output tab shall show, in arrival order: each failure's message, details and expected/actual; `message` service messages; process lines that are not service messages (`T:core/Output/Teamcity/Teamcity/TeamcityLogger.php:328-337`).
29. The Output tab of a group shall start each test's text with its Testo icon and its name as a link; when the user clicks the link, the panel shall select that test (`K:tests/console/TestoChannelsUi.kt:1083-1096,1816-1824`).
30. Channel and All tabs shall show cards with a sticky header `#N`, `· channel` (All only), `· <test link>`, ` — <description>`, the level at the right, and a Copy button on hover (`:1018-1025,1360-1438`).
31. The level label shall take its colour from the theme token of its group: `--vscode-testing-iconFailed` for emergency, alert, critical, error and stderr; `--vscode-editorWarning-foreground` for warning; `--vscode-terminal-ansiYellow` for notice; `--vscode-terminal-ansiBlue` for info; `--vscode-terminal-ansiCyan` for debug; `--vscode-descriptionForeground` otherwise.
32. The model shall merge consecutive messages of one channel and one test into one card; a `c` message starts a card of its own that nothing merges into (`K:tests/console/ChannelMessageFlags.kt:21-35`; `P:docs/channels/message-flags.md:52-71`).
33. When the model joins two messages in a card, it shall insert max(previous `after`, current `before`) minus the line breaks already at the boundary, never below 0, with `before`/`after` = 0/0 for `s`, 1/0 with no flag, 1/1 for `b`, 2/2 for `n`; the last of `s`, `b`, `n` wins; unknown letters are ignored (`K:tests/console/ChannelMessageFlags.kt:37-80`).
34. While a group or the root is selected, the panel shall leave out `t` messages from every tab; while their own test is selected, it shall show them (`P:docs/channels/message-flags.md:58,91-92`; `K:tests/console/TestoChannelsUi.kt:1220-1221`).
35. If a tab would hold more than 300 cards, the panel shall show the first 300 and the line `… further messages hidden (showing first 300)` (`K:tests/console/TestoChannelsUi.kt:1236-1316,1915`).
36. When the user picks a level in the picker `{level} +` (the 8 PSR-3 levels, capitalised), the panel shall hide the messages below it in every tab and store it in the user setting `testo.console.minLogLevel`, default `info` (`K:tests/console/LogLevelFilter.kt:24-57`; `K:tests/console/TestoLogLevelFilterAction.kt:21-52`; `B:25`).
37. The level filter shall always show messages with no level, an unknown level, `stdout` or `stderr` (`K:tests/console/LogLevelFilter.kt:24-57`).
38. When `buildProblem` arrives, the panel shall show `⚠ Build problem [identity]: description` in Output and in All once per `identity`, or per description when `identity` is empty (`K:tests/console/TestoOutputToGeneralEventsConverter.kt:244-251`). The notification is S1's (map R8).
39. If any node message of a run, `testStdOut`/`testStdErr` included, has no `nodeId`, then the run reader shall stop reading service messages for that process and raise `tooOld` once (`K:tests/console/TestoProtocolGate.kt:40-45`).

### Icons, folding, links, theme

40. A channel tab's icon shall be the codicon that the `icon=` hint, else the channel name, matches in the ported map (`K:tests/console/ChannelIcons.kt:26-82`); with no match, slot `floorMod(javaHashCode(name), 11)` of the 10 pool icons plus a dot (`K:tests/console/TestoChannelsUi.kt:974-978,1920-1932`). The map from IntelliJ icons to codicons is a table in `src/panel/model/channelIcons.ts`.
41. A channel tab's tint shall be the `color=` hint, else the first ANSI colour of its output, else the hue `floorMod(javaHashCode(name), 360)` at saturation/brightness 0.55/0.55 on light and high-contrast light themes and 0.50/0.82 on dark and high-contrast dark themes (`:981-1004`).
42. When the Output tab shows a stack trace, the panel shall fold the `#N` frames after the first `[internal function]` frame into `[internal stacktrace N lines]` and identical consecutive frames into `(repeated N times)`; a click unfolds them (`K:ui/TestoStackTraceConsoleFolding.kt:17-37`; `K:tests/console/TestoRepeatedFrameFolding.kt:13-27`).
43. When the user clicks a `path.php:N` or `path.php(N)` reference in any tab, the extension shall open that file at line N (`K:tests/console/PhpBacktraceFileFilter.kt:32-38`).
44. The panel shall take every colour except the channel tints of criterion 41 and the status SVGs from `--vscode-*` theme variables, and show the `*_dark` status SVGs under the body class `vscode-dark`, and under `vscode-high-contrast` without `vscode-high-contrast-light`.
45. The webview shall run under the CSP `default-src 'none'; script-src 'nonce-<per load>'; style-src ${cspSource}; font-src ${cspSource}; img-src ${cspSource}`, with `localResourceRoots` = the extension's `dist/` and `media/`.

## Changes

| Area | Change |
|---|---|
| `src/testo/runReader.ts` (shared with S1) | Read `testCount`, the `testSuiteFinished` `status`, `assertions`, `duration`, `channel` (name and flags), `level`, `icon`, `color`; keep `cancelled`, `flaky`, `risky` as statuses; emit the time marks; widen the gate (39). Emit a `message` event (text, status) for standalone `message` service messages, today dropped (`V:src/testo/runReader.ts:104-105`; `V:src/vscode/testRunner.ts:142`). Give `problem` its `identity` and dedup by `identity`, else by description (38; today an empty `identity` is a key, `:109-118`); S1's notification dedup changes with it and its tests are re-checked. |
| `src/vscode/testRunner.ts` | Map the new statuses for the Test Explorer; give each process an index; report stop, exit codes and spawn failures to the model; feed the model. |
| new `src/panel/model/` (pure) | Tree by namespaced node id, statuses, counters, filter, timings, cards with the flag and merge rules, truncation, level filter, folding, icon/tint picks. |
| new `src/panel/` + `media/panel/` | `WebviewViewProvider`, message protocol, webview script and CSS, the copied SVGs. |
| `src/extension.ts` | Register the provider and the Expand/Collapse commands. |
| `package.json` | A `panel` view container `testo-panel` with the view `testo.panel` (`"type": "webview"`); the activity-bar `testo` stays. The Expand/Collapse title buttons; the setting `testo.console.minLogLevel`. Dependencies `@vscode/codicons`, `@vscode-elements/elements`; dev dependency `happy-dom`. |
| `esbuild.mjs` | A second, browser-target bundle for `media/panel/`; copy `codicon.css` and `codicon.ttf` from `@vscode/codicons/dist/` into `dist/`. |
| `.vscodeignore` | Ship `media/` and `dist/`. |

## Risks

- **Large runs.** Thousands of messages can slow the webview. Post batched updates at most every 100 ms (`K:tests/console/TestoProgressAction.kt:608`), plus the 300-card cap.
- **A hidden webview is not live.** The model lives in the extension host and sends the whole state when the view becomes visible.
- **`runReader.ts` is shared with S1.** New event shapes can break S1; its tests stay green.

## Open questions (decided)

All five were decided as recommended by the lead on 2026-12-23 (#487); Q1's answer is criterion 10a.

1. **Counter filters and output.** Should a pressed counter also narrow the output tabs? The docs say yes (`D:docs/guide/ide-plugin.md:43`) and the mockup does it (`M:IdeRun.vue:229-230`); the IDEA code does not (`K:tests/console/TestoChannelsUi.kt:363-364`, `leavesOf` ignores the filter). Recommended: narrow, as the docs say. Why it matters: one more criterion after 10, and its test.
2. **Show Passed / Show Ignored toggles.** Recommended: out of S4; the counters cover the need. Why it matters: four more criteria.
3. **Highlighting by channel extension, previews and file-type icons.** Recommended: a follow-up slice S4c. A highlighter (Shiki) adds megabytes to the bundle, and a webview cannot read the user's file icon theme. Why it matters: the size of S4.
4. **Runs of several processes.** Recommended: one root; each process's top-level suites hang under it, node ids prefixed by the process index; while the run spans more than one workspace folder, one group per folder sits between the root and the suites. Why it matters: criteria 5, 6 and 13 and their tests.
5. **Reveal on run.** VS Code's `testing.openTesting` (default `openOnTestStart`) opens Test Results in the same bottom panel when a run starts. Recommended: reveal the Testo view at the first `testStarted`, after VS Code's own open, with `show(true)` (no focus); before the user has opened the view once, it is not resolved and nothing is revealed. The extension does not change `testing.openTesting`. Why it matters: criterion 2; the other answer is no reveal at all.

## Test plan

**Unit tests** (vitest, `test/unit/panel/*.test.ts`, pure model). Fixtures: `test/fixtures/teamcity/*.txt`, recorded from Testo @ `87e0b160` against `test/fixtures/workspace`: `pass.txt`, `fail.txt`, `stopped.txt`, `channels.txt` (every flag, every level, `t` messages, 301 `/c` messages of one channel), `two-processes.0.txt` and `.1.txt` (one folder, a whole file and a filtered test), `two-folders.a.txt` and `.b.txt` (one process per folder); the test feeds each file with its process index and folder.

| Criteria | Test |
|---|---|
| 1, 3, 4, 6, 9, 14 | Feed a fixture line by line; assert ring, totals, verdict per row of the table, counters, tooltip text. |
| 2 | A mock view: `show(true)` called once at the first `started`, not called while unresolved. |
| 5 | `two-processes.*.txt`: both processes' top-level nodes under the root, no id clash; `two-folders.*.txt`: one group per folder with the worst child status. |
| 7 | A run with no process: verdict and Output text. |
| 8 | `stopped.txt`: open tests are `cancelled`, counters include them. |
| 8a | A fixture cut after a `testStarted`, exit code 255, no stop: the open test is `aborted`, the verdict `failure`. |
| 10, 10a, 11 | Filter function over a fixed tree; the tab sets of a group with a pressed counter. |
| 12, 13 | Timing maths with fixed timestamps: under and over 60 s, each tooltip line shown and hidden. |
| 15, 16, 18 | Interleaved messages, an orphan, group duration sums. |
| 23–27 | Tab sets for a leaf, a group, a late channel, a kept title. |
| 28 | Output tab content of `fail.txt`. |
| 32–35 | One case per flag and per flag pair in 33; `t` under a group and a leaf; 301 cards. |
| 36, 37 | Level filter, the always-shown kinds. |
| 38, 39 | Dedup with and without `identity`; the gate on `testStdOut` without `nodeId`. |
| 40, 41 | `javaHashCode` against Java values for 5 names; map hits; pool slot; tint order. |
| 42, 43 | Folding cases from `P:src/test/` where present; link parsing of both forms. |

**Webview DOM tests** (happy-dom, `test/unit/panel/dom/*.test.ts`):

| Criteria | Test |
|---|---|
| 10, 11 | Counter click posts `filter`; `aria-pressed` toggles. |
| 17, 19 | Icon class per status; `loading~spin` on a running node; `title` text. |
| 20, 43 | Double-click and Enter post `open` with the node id; a link click posts `open` with path and line. Host side (unit): the node id resolves to the item range, or the file top with no item. |
| 22 | Arrow keys move the selection; roles present. |
| 29 | The test link click posts `select`. |
| 30, 31 | Header text; level colour variable. |
| 36 | Picking a level posts `setLevel`. |
| 42 | A click on a fold unfolds it. |
| 44, 45 | Dark and high-contrast SVG swap; CSP meta with nonce. |

**Manual check** in the Extension Development Host against `test/fixtures/workspace`: a passing run, a failing run, a run stopped mid-way, a run of two folders, a retried test (map C11: only the counted attempt shows), Expand/Collapse (21). A screenshot of each is attached to the item.

## Task slices (build order)

Each criterion sits in one slice; each slice ends with the panel showing its part in a real run.

| # | Slice | Criteria | Needs |
|---|---|---|---|
| S4.1 | Run model, reader additions, the webview view and build pipeline, summary row and tree | 1–6, 8, 8a, 9–22, 39, 44, 45 | #485 on `main`; the S1 tests stay green |
| S4.2 | Output tabs, cards, flags, merge, truncation, level picker, build problem, a run that never started, counters narrowing the tabs | 7, 10a, 23–38 | S4.1 |
| S4.3 | Channel icons and tints, stack folding, file links | 40–43 | S4.2 |
