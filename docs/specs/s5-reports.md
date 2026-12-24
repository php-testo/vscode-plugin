# Spec S5: reports

| | |
|---|---|
| Version | 0.5 (#510: criterion 19 names the menu of a report the run did not write) |
| Date | 2026-12-24 |
| Status | Approved |
| Approved by | the lead, under the person's delegation, 2026-12-23 (#494, note rev 13); v0.4 adds the notification the lead asked for in that note; v0.5 approved by the lead, under the person's delegation, 2026-12-24 (#510, note rev 5) |
| Item | #494 (parent #490); map `docs/feature-map.md` rows H1–H4, slice S5, §1.6, §1.7 |

Prefixes:

| Prefix | Source |
|---|---|
| `P:` | IDEA plugin repo root `github.com/j-plugins/testo-plugin` @ `24f4fb0` |
| `K:` | `P:src/main/kotlin/com/github/xepozz/testo/` |
| `PS:` | `P:src/phpstorm/kotlin/com/github/xepozz/testo/phpstorm/` |
| `B:` | `P:src/main/resources/messages/TestoBundle.properties` |
| `T:` | Testo `github.com/php-testo/testo` @ `87e0b160` |
| `V:` | this extension, `main` @ `d8f56c9` |
| `API:` | `@types/vscode` 1.100 `index.d.ts` |
| `W:` | VS Code 1.122.1 `resources/app/out/vs/workbench/contrib/webview/browser/pre/index.html` |
| `S4:` | the approved spec `docs/specs/s4-testo-panel.md` v0.2 |

## Goal

Every run writes Testo's HTML and JUnit reports, and the user opens the HTML report in a VS Code tab or the browser with one click: from the Testo panel, a command, or on its own when the run ends.

## Scope

**In scope:** the `--log-html` and `--log-junit` arguments for every profile; the run folders, shared with S6, and their pruning; a version gate for `--log-html`; reading `testoReport`; the output line, the command «Testo: Open Report», the report tab, the browser; auto-open; a notification after a run; the report button in the panel's summary row (S4).

**Out of scope:** coverage reports (S6); the run archive (S7); path mappings for containers (S10); the mutation report (S9); auto-open choices per report name, as IDEA keys them (`K:tests/console/TestoReportAutoOpen.kt:17`): one setting covers every HTML report; buttons for JUnit reports (IDEA has none either, `K:tests/console/TestoReportStore.kt:22,30-32`).

**Differs from IDEA on purpose:** once a run has ended without writing a report, that report's «Open in VS Code» and «Open in Browser» are disabled (criterion 19); IDEA keeps them enabled, so a click arms a run that is over (`K:tests/console/TestoReportAction.kt:548-568`, no `update`).

## Assumptions

1. **Two layouts.** A `.html` destination gives one self-contained file with the stylesheet and scripts inlined; any other gives `index.html` with relative `assets/` files, the default of a bare `--log-html` and of `testo.php` (`runtime/report`) (`T:core/Output/Html/Internal/Writer.php:43,110-111,126-138`; `T:core/Output/Html/HtmlPlugin.php:44,56`). Testo creates missing parent folders (`Writer.php:78-80`). The template names no `http` URL.
2. **`testoReport` is sent when the session starts**, with the path where the file will be (`T:core/Output/Html/Internal/HtmlReportSink.php:121-125`; `T:core/Event/Report/ReportFileGenerating.php:8-11`; JUnit `T:core/Output/JUnit/JUnitPlugin.php:212-215`). It carries `format`, `path`, `name`, and `relativePath` only for a report under Testo's working directory (`T:core/Output/Teamcity/Teamcity/Formatter.php:423-424`; `T:core/Output/Teamcity/Teamcity/TeamcityLogger.php:359-365`). Testo always sends a name: «HTML report», «JUnit report» (`HtmlPlugin.php:85`; `JUnitPlugin.php:210`).
3. **Several reports per run.** One run starts one or two Testo processes per workspace folder (`V:src/testo/commandLine.ts:55-57`). A report set in `testo.php` is written next to the flag's report, not instead of it (`HtmlPlugin.php:140-142`; `JUnitPlugin.php:66-75`), at the same path by every process.
4. **Versions.** `--log-html` and `testoReport` exist from Testo 0.10.41 (commits `d850a8c7`, `83deabaa`); `--log-junit` exists in 0.10.39 (`T@0.10.39:bridge/symfony-console/src/Command/Run.php:141`). An unknown option fails the run.

## Current state

- **No report flags** and no `testoReport` event (`V:src/testo/runReader.ts:5-39`). The user's `--teamcity` is detected by an exact element match (`V:src/testo/commandLine.ts:33`).
- **Versions.** The Testo version is read from the banner after the process starts (`V:src/testo/runReader.ts:68-75`); a too old Testo only gets a warning (`V:src/vscode/testRunner.ts:213,239`). Nothing compares versions before a run.
- **Processes** are numbered 0, 1, 2… over the whole run, across folders (`V:src/vscode/testRunner.ts:28,103`; `V:src/vscode/runObserver.ts:2`).
- **IDEA writes both reports on every run** into one folder per run configuration, overwritten each run (`K:tests/run/TestoReportFlags.kt:8-35`; `K:launch/TestoRunSelection.kt:40-41`). It skips both flags when its folder is out of reach of the interpreter (`PS:tests/run/TestoRunConfiguration.kt:221-231`; `B:147`).
- **IDEA store.** A report counts only after the process exits and if modified at or after the run start floored to a second (`K:tests/console/TestoReportStore.kt:90-106`); `relativePath` is tried under the working directory, else the project root (`:231-234`; `K:tests/TestoConsoleProperties.kt:126`). One tab per report is reused and reloaded (`K:ui/TestoReportEditor.kt:117-120`).
- **IDEA button.** One cell per report path (`K:tests/console/TestoReportAction.kt:152`). Green while the run goes on and an auto-open applies; blue once written (`:241,290-292,531-533`). A click before the report exists arms it; a click on green mutes this run's auto-open (`:213-214,313-334`). The browser is the fallback only when the web view is unavailable (`:345`; `K:ui/TestoReportEditor.kt:114`).
- **The report navigates by hash**: links `#/…` and a `hashchange` listener (`T:core/Output/Html/resources/assets/report.js:252-255,325,427,1609`). A webview cancels every link click and only scrolls to an element whose id is the fragment (`W:546-560`).
- **Panel.** S4 builds the summary row and leaves the report button to S5 (`S4:36`).

## Acceptance criteria

Report settings are read from the process's workspace folder.

### Writing and reading

1. When the extension starts a Testo process of any profile while `testo.reports.html` is true and the Testo version is 0.10.41 or later (Q4), it shall add `--log-html=<run folder>/p<N>/report.html`, where `N` is the process's index in the run.
2. When the extension starts a Testo process of any profile while `testo.reports.junit` is true, it shall add `--log-junit=<run folder>/p<N>/junit.xml`.
3. If `testo.runnerOptions` holds `--log-html` or `--log-junit`, bare or as `--log-…=<value>`, then the extension shall not add its own flag of that name.
4. If `testo.reports.html` is true, the user passed no `--log-html`, and the Testo version is older than 0.10.41 or unknown, then the extension shall add no `--log-html` and write «HTML reports need Testo 0.10.41 or later.» once per run to the run's output.
5. When a run starts, the extension shall create its run folder `runs/<run id>/` and its parents under the extension's workspace storage folder, with a run id that sorts by start time, and a `run.json` (profile kind, workspace folders; the written reports once the run ends); then it shall delete every other run folder except those of runs in progress, of the 5 most recently started runs counting the new one, and of each workspace folder's latest coverage run whose `run.json` lists a report (S6).
6. When Testo writes a `testoReport` message, the extension shall record its `format`, `path`, `name` («Report» when missing) and `relativePath` for that process.
7. When a Testo process has exited, the extension shall take an announced report as written at the first of `path` and `<process working directory>/<relativePath>` that exists and was modified at or after the run start floored to the whole second; otherwise as not written. S6 uses the same rule. IDEA's project-root fallback is left out: Testo computes `relativePath` from its own working directory (`TeamcityLogger.php:361`).
8. When a run ends with written HTML reports, the extension shall write «HTML report: <path>» to the run's output once per distinct path.

### Opening

9. When the user runs «Testo: Open Report», the extension shall open the latest ended run's written HTML report the way `testo.reports.openIn` names; with more than one distinct path, it shall first offer a pick list labelled with the report name and the workspace folder; with none, it shall show «No Testo report from the latest run.»
10. When the extension opens a report in a tab, it shall show it in a webview tab titled with the report's name, with scripts enabled, `retainContextWhenHidden`, the report's folder as the only local resource root, a `<base>` set to that folder's webview URI, the content security policy `default-src 'none'; script-src 'unsafe-inline' <cspSource>; style-src 'unsafe-inline' <cspSource>; img-src data: <cspSource>`, and one inline script of its own that turns a click on a link whose `href` attribute starts with `#` into a `location.hash` change.
11. When the extension opens a report whose workspace folder, name and name number (criterion 15) match an open report tab, it shall load the report into that tab, even from the same path, and reveal it.
12. When the extension opens a report in the browser, it shall pass the file's URI to `env.openExternal`.
13. If the tab cannot read the report file, then the extension shall show an error with the path and the read error, and write both to the Testo output channel.
14. When a run that was not cancelled ends, the extension shall open each written HTML report of that run once: the way its button was armed (criterion 18), else the way `testo.reports.autoOpen` names unless the user muted it for this run; none when `autoOpen` is `never` and nothing is armed. A cancelled run opens nothing; its output line and buttons stay.

### Panel button (S4)

15. While the panel shows a run, its summary row shall end with one button per distinct announced HTML report path of that run, labelled with the report's name; a name that repeats gets « 2», « 3» … in announcement order.
16. While the run is in progress, a button shall be green with «The report will open when the run finishes — click to cancel» when it is armed, or when `autoOpen` is not `never` and not muted; else grey with «Waiting for the test run to finish» (`B:52-53`).
17. When the run ends, a button shall turn blue with «Open the report» if its report is written, else stay grey with «Testo announced this report but did not write it in this run» (`B:50-51`).
18. When the user clicks a blue button, the extension shall open the report the way `testo.reports.openIn` names; a grey button during the run, it shall arm it that way; a green button, it shall disarm it and mute auto-open for this run.
19. When the user opens a button's menu, the panel shall offer «Open in VS Code» and «Open in Browser», which open a written report, or arm that way while the run is in progress, and are shown disabled once the run has ended without writing the report (unlike IDEA, see Scope); and, only once the report is written, VS Code's own «Reveal in File Explorer» command (its label per platform) and «Copy Path».

### Settings and notification

20. When a `testo.reports.*` setting holds a value outside its type, the extension shall use its default: `html` true, `junit` true, `openIn` `tab`, `autoOpen` `never`, `notify` true.
21. When a run that was not cancelled ends with a written HTML report that criterion 14 did not open, while `testo.reports.notify` is true, the extension shall show one information notification «Testo report is ready.» with the action «Open Report», which opens that run's report as criterion 9 does (map H2; Q1).

## Changes

| Module | Change |
|---|---|
| `package.json` | `testo.reports.html`, `junit` (boolean, scope `resource`); `openIn` (`tab`, `browser`), `autoOpen` (`never`, `tab`, `browser`), `notify` (boolean), scope `window`. Command `testo.openReport`. |
| new `src/testo/installedVersion.ts` | The Testo version before the run (Q4); shared with S6. |
| `src/testo/commandLine.ts` | Criteria 1–3 from a report plan passed in (paths, version). |
| `src/testo/runReader.ts` | A `report` event from `testoReport` (criterion 6); shared with S6, built once. |
| new `src/testo/runFolders.ts` | Run ids, `run.json`, pruning, the time rule (criteria 5, 7). |
| new `src/testo/reports.ts` | Distinct paths, pick list entries, the tab HTML and key, arm, mute, auto-open and notification decisions, settings validation (criteria 4, 8–11, 14–21). |
| new `src/vscode/reports.ts` | A thin adapter: storage, output, the command, the webview, `openExternal`, errors, the notification (criteria 9–14, 21). |
| S4's panel model and webview | Criteria 15–19. |

## Risks

- **Inline scripts in the tab.** The CSP allows `'unsafe-inline'`: the single-file report has no other way to run. A nonce cannot be used for the extension's own script, since a nonce disables `'unsafe-inline'`. The policy allows no network.
- **`env.openExternal` with a `file:` URI** opens the default application for `.html`, usually but not always a browser (`API:10795-10808`). In a Remote window the file lies on the remote host: the browser and Reveal cannot reach it; the tab can.
- **A container or wrapper interpreter** (`testo.php`) cannot see the host's run folder; Testo creates the folder inside the container and the host never finds the file, so buttons stay grey. Workaround: turn the report settings off. S10 maps paths.
- **A `testo.php` report path** is overwritten by each process of a run; the last one wins.
- **Pictures the report links outside its folder** do not load in the tab. **Disk use:** five run folders and the kept coverage runs.

## Decisions

Decided by the lead under the person's delegation on 2026-12-23 (#494, note rev 13): Q1 against the recommendation, Q2–Q4 as recommended. No IDEA feature is dropped outright.

1. **A notification after each run, as the map's H2 suggests?** Recommended: no. Decided: yes, behind `testo.reports.notify`, default on (criterion 21).
2. **Open in a VS Code tab or the browser by default?** The map's H3 recommends the browser; IDEA defaults to its web view (`K:tests/console/TestoReportAction.kt:309-310`). Recommended: a tab. It works in Remote windows, and criterion 10 handles both layouts and restores the report's hash navigation; S5.1's stand check proves it. Why it matters: the default of `openIn`, criteria 9, 14, 18.
3. **How long to keep run folders?** Recommended: criterion 5 until S7 brings its archive. IDEA overwrites one folder per configuration, which does not fit several processes or parallel runs. Why it matters: disk use, and S9, which needs the latest coverage-xml.
4. **How does the extension know the Testo version before a run?** Recommended: walk up from `testo.executable` to the first folder holding `composer/installed.json` and read package `testo/testo`; a missing file or a `dev-` version is unknown, and unknown counts as too old (criterion 4), since an unknown option fails the whole run. Alternative: run `testo --version` once per folder. Why it matters: criteria 1 and 4, and S6's `--coverage-level`.

## Test plan

| Criteria | Test |
|---|---|
| 1–3 | Unit (`test/unit/commandLine.test.ts`): argv with both reports, each one off, a user `--log-html=x`, Testo 0.10.40 and unknown (no `--log-html`), process index 2 (`p2`). |
| 4, 8, 9, 14, 21 | Unit (`test/unit/reports.test.ts`), at run level: the version line once for a run of two folders, and not with `html` off or a user flag; one output line per distinct path; pick list entries for no, one and two reports; armed, auto-open, muted and cancelled ends; the notification with `notify` on and off, after an auto-open, after a cancel. |
| 5, 7 | Unit (`test/unit/runFolders.test.ts`) on a temporary directory and a fixed clock: run ids sort by start; `run.json`; six runs leave five counting the new one; a run in progress and a folder's latest coverage run with a report survive; files before and after the floored start; a file found only under `relativePath`. |
| 6 | Unit (`test/unit/runReader.test.ts`): `testoReport` with and without `relativePath` and `name`. |
| Q4 | Unit (`test/unit/installedVersion.test.ts`): `vendor/bin/testo` finds `vendor/composer/installed.json`; a `dev-` version; no file. |
| 10, 11, 20 | Unit (`test/unit/reports.test.ts`): the tab HTML (CSP, `<base>`, the added script), the tab key across two runs, settings with invalid values. |
| 10–13 | Stand check in S5.1 on `V:test/fixtures/workspace`, with the flag's single file and with a bare `--log-html` (directory layout, Testo 0.10.45+): in the tab the report's tabs, links, filters and theme switch work, also after switching to another tab and back; the next run's report loads into the same tab; «Open in Browser» opens the system browser; a deleted report shows the error. |
| 15–19 | Unit on the panel model: one button per path, label numbering, the state after each click and at the end of the run; webview snapshot tests (as in S4) of grey, blue and green buttons and the menu with a written report, during the run before one is written (open entries enabled, a click arms), and after a run that did not write it (open entries disabled, no Reveal or Copy Path). |

## Task slices (build order)

| # | Slice | Criteria | Needs |
|---|---|---|---|
| S5.1 | Version, report flags, run folders, `testoReport`, resolution, the output line, the command, tab and browser, auto-open, settings | 1–14, 20, 21 | — |
| S5.2 | The report button in the panel | 15–19 | S5.1; S4.1 (the summary row) |
