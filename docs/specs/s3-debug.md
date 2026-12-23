# Spec S3: debug profile

| | |
|---|---|
| Version | 0.3 (review round 2, the last: Stop is seen when the session starts stopping; cancel wins over a session end; the session is found by a run key; `XDEBUG_CONFIG` removed from the child; the Xdebug check per interpreter) |
| Date | 2026-12-23 |
| Status | Approved |
| Approved by | the lead, under the person's delegation, 2026-12-23 (#494, note rev 9) |
| Item | #494 (parent #490); map `docs/feature-map.md` rows F5, F6, slice S3; map decision Q5 |

Prefixes:

| Prefix | Source |
|---|---|
| `P:` | IDEA plugin repo root `github.com/j-plugins/testo-plugin` @ `24f4fb0` |
| `PS:` | `P:src/phpstorm/kotlin/com/github/xepozz/testo/phpstorm/` |
| `O:` | `P:src/openide/kotlin/com/github/xepozz/testo/openide/` (the OpenIDE build) |
| `OT:` | `P:src/openideTest/kotlin/com/github/xepozz/testo/openide/` |
| `BL:` | `P:src/test/testData/baseline/` |
| `T:` | Testo `github.com/php-testo/testo` @ `87e0b160` |
| `V:` | this extension, branch `feat/skeleton` @ `c014d36` (#485, not yet on `main`) |
| `X:` | PHP Debug extension `xdebug.php-debug` 1.40.1, as published on the VS Code Marketplace; `X:` paths are inside that package |
| `API:` | `@types/vscode` 1.100 as installed in the skeleton worktree, `node_modules/@types/vscode/index.d.ts` |

## Goal

Any item of the Test Explorer can be debugged: a breakpoint in a test or in the code under test stops the run in VS Code's debugger, and the results still arrive in the Test Explorer as in a plain run.

## Scope

**In scope:** a Debug run profile; the Xdebug arguments and environment of the Testo process; one PHP Debug listening session per debug run, started and stopped by the extension; the checks for a missing PHP Debug extension, a missing Xdebug, a taken port and a debug run already in progress; the setting `testo.debug.port`.

**Out of scope:** joining a PHP Debug listener the user started (Q2); the user's `launch.json` options (`skipFiles`, `pathMappings`, `xdebugSettings`), so PHP Debug's defaults apply; path mappings and containers (S10); debug flags in a coverage run (S6; the IDEA plugin sends them there, map §6); Xdebug 2 and the Zend Debugger; mutation (S9).

## Assumptions

1. **Testo runs every test in its own process.** No PHP child processes are started under `T:core` or `T:plugin` (no `proc_open`), and `--parallel` is never sent (map §1.1). So each Testo process makes one Xdebug connection.
2. **Xdebug 3 only.** Testo needs PHP 8.2 or newer (`T:composer.json:31`), which Xdebug 2 does not support. The Xdebug 2 settings `xdebug.remote_*` that the IDEA baseline still sends (`BL:command-coverage.txt:17-20`) are left out.
3. **The settings reach PHP.** `-d` values override `php.ini`. The environment variable `XDEBUG_MODE` overrides `xdebug.mode`, so the extension sets it as well. An `XDEBUG_CONFIG` in the user's environment may override `-d` values such as `client_port`, so the extension removes it from the child's environment. S3.1's exit check confirms this with `xdebug.mode=off` and `xdebug.client_port=9000` in `php.ini`, and with `XDEBUG_CONFIG=client_port=9000` in VS Code's environment.
4. **The session listens when VS Code reports it started.** PHP Debug answers the launch request only after its server listens (`X:out/phpDebug.js:357-373`). `startDebugging` «resolves when debugging could be successfully started» (`API:17237`). S3.1's exit check confirms this with a breakpoint in the first test of the run.
5. **`testo.php` names the PHP interpreter itself**, as its description asks on Windows (`V:package.json`, setting `testo.php`). Killing the child process therefore kills PHP; a wrapper script would leave PHP running.
6. **Paths need no mapping.** Testo runs where the extension runs (local, or the remote host under Remote-SSH, WSL or Dev Containers).

## Current state

- **Profiles.** Only a Run profile is registered (`V:src/extension.ts:26`). The extension's test API runs only through it (`V:src/extension.ts:13-14,40`).
- **Process.** `spawn(settings.php, [executable, ...testoArguments], { cwd })`: no PHP arguments before the script, and the environment is inherited unchanged (`V:src/vscode/testRunner.ts:92,105`).
- **Runs.** A run goes folder by folder, reading each folder's settings (`V:src/vscode/testRunner.ts:26-31,65`). Within a folder it starts up to two processes one after another (`V:src/testo/commandLine.ts:55-57`; `V:src/vscode/testRunner.ts:88-93`). A folder can end with no process at all: Testo missing, or every target outside the working directory (`:79-86`). Cancel kills the running child (`:106`). `TestRun.end()` resets every test with no outcome (`API:18534-18535`).
- **IDEA, OpenIDE build.** PHP's debug arguments come first, then the script, then Testo's arguments; the variables go into the environment; a failure before the session lets the listener go and kills the process (`O:tests/run/TestoDebugRunner.kt:28-33,90-106`). Its test uses `-dxdebug.mode=debug -dxdebug.start_with_request=yes` and `XDEBUG_SESSION` (`OT:TestoDebugRunnerTest.kt:40-41,89-101`). The PhpStorm baseline passes `-dxdebug.mode=debug -dxdebug.client_port=9003 -dxdebug.client_host=127.0.0.1` in a coverage run with PCOV (`BL:command-coverage.txt:13-15,21-23`).
- **IDEA, PhpStorm build.** The arguments come from PhpStorm's own debugger (`PS:tests/run/TestoDebugRunner.kt:61-67`), so they are not visible in the plugin.
- **PHP Debug, listen-only launch.** A `launch` with no `program` and no `runtimeArgs` opens a TCP server on `port` (default 9003) and `hostname` (default `::`, every interface) (`X:out/phpDebug.js:335-336`; `X:package.json:250-254`). Listening fails into an error response (`X:out/phpDebug.js:304-307,368-371`). An `env` without a program is an error (`:341-346`).
- **VS Code.** `startDebugging` saves all unsaved files first (`API:17232`) unless `suppressSaveBeforeStart` is set (`API:17043`). `testRun` links a session to a test run «in UI actions» (`API:17060-17065`).
- **Xdebug check.** `php --ri xdebug` exits 0 when Xdebug is loaded. For a missing extension it prints «Extension '<name>' not present.» and exits 1. This was observed on Windows on 2026-12-23, through a `php.bat` wrapper.

## Acceptance criteria

### Profile and process

1. When the extension activates, the extension shall register a test run profile «Debug» of kind `Debug` on the Testo controller, which accepts every item the Run profile accepts.
2. When the user debugs items, the extension shall start each Testo process with the Testo arguments the Run profile would use for the same items, and with `-dxdebug.mode=debug -dxdebug.start_with_request=yes -dxdebug.client_host=127.0.0.1 -dxdebug.client_port=<testo.debug.port>` between the PHP interpreter and the Testo script.
3. When the extension starts a Testo process for a debug run, it shall give the process the inherited environment with `XDEBUG_MODE=debug` and without `XDEBUG_CONFIG`.
4. When a debug run starts, the extension shall start one PHP Debug session (`type: php`, `request: launch`, `name: Testo debug`, `testoRunId: <run id>`, `port: <testo.debug.port>`, `hostname: 127.0.0.1`, no `program`, `runtimeArgs` or `env`) with the options `testRun` (the run) and `suppressSaveBeforeStart: true`, and shall start the first Testo process only after VS Code reports the session as started.
5. While a debug run has more than one Testo process, in one folder or across folders, the extension shall use its one session for all of them and start them one after another.
6. When Testo writes results during a debug run, the extension shall report them in the Test Explorer as it does for a Run profile run.

### Lifecycle

7. When a debug run ends for any reason (its last process exits, no process was started because every folder's Testo is missing or every target lies outside its working directory, or the run is cancelled), the extension shall stop the session it started for that run.
8. When the session of a debug run starts stopping (VS Code sends its adapter `disconnect` or `terminate`, or the session ends) before the run's last Testo process has exited, the extension shall start no further process of the run, kill the running process if it is still alive, and end the test run. PHP Debug answers Stop by ending the script itself within about 500 ms (`X:out/phpDebug.js:1198-1250`), so the process often exits before the session has ended.
9. When a debug run ends because its session started stopping, the extension shall mark each test of the run that started and has no outcome as errored with the message «Stopped: the debug session ended».
10. When the user cancels a debug run before its session started stopping, the extension shall kill the running Testo process as a Run profile run does, and criterion 9 shall not apply.

### Failures

11. If the extension `xdebug.php-debug` is not installed or is disabled, then the extension shall show an error that names it, with a button that opens it in the Extensions view, and start neither a session nor a Testo process.
12. Before the session starts, the extension shall run `<testo.php> --ri xdebug` once for each distinct `testo.php` among the run's folders. If one cannot be started, then the extension shall show the error «Could not start <testo.php>. Set testo.php to the PHP interpreter.»; if it exits with a non-zero code, the error «Xdebug is not loaded in <testo.php>.»; in both cases it shall start neither a session nor a Testo process (Q3).
13. If VS Code reports that the session did not start, then the extension shall show an error naming the port and the setting `testo.debug.port`, start no Testo process, and end the test run.
14. While a debug run of the extension is in progress, when the user starts another debug run, the extension shall show «A Testo debug run is already in progress.» and end the new run with no process.

### Setting

15. When `testo.debug.port` holds an integer from 1 to 65535, the extension shall use it for the session and the Testo processes; any other value means 9003. The setting has the scope `window`, so every folder of a workspace uses one port.

## Changes

| Module | Change |
|---|---|
| `package.json` | Setting `testo.debug.port` (integer, default 9003, scope `window`). No `extensionDependencies`: PHP Debug stays optional (map Q5). |
| `src/vscode/settings.ts` | Read `debugPort` (criterion 15). |
| new `src/testo/debugLaunch.ts` | The PHP arguments, the environment and the session configuration of criteria 2–4, as plain data with no `vscode` import. |
| new `src/testo/debugRun.ts` | The order of a debug run (checks, session, processes, stop) over injected functions for spawning, the session and messages, with no `vscode` import, so unit tests drive criteria 5 and 7–14. A session already stopped when the run ends is not an error: the `testRun` link may stop it first. |
| new `src/vscode/debugSession.ts` | Subscribe to `onDidStartDebugSession` before `startDebugging`, which returns only a boolean (`API:17239`), and keep the session whose configuration carries the run's `testoRunId`; a debug adapter tracker on that session reports `disconnect` and `terminate` (criterion 8); `stopDebugging(session)` (criterion 7). |
| `src/vscode/testRunner.ts` | Pass PHP arguments and an environment to `spawn`; hand debug runs to `debugRun.ts` with the real functions. |
| `src/extension.ts` | Register the Debug profile (criterion 1); return it from `TestoExtensionApi` as `debugProfile`, so the extension test can see it. |

## Risks

- **Port 9003 is often taken** by a listener the user keeps running; criterion 13 names `testo.debug.port`, which the user sets once to another port.
- **Exposure.** PHP Debug's default `hostname` `::` listens on every interface. Criterion 4 binds to `127.0.0.1`.
- **Another extension registers the debug type `php`** (for example a commercial PHP extension). `startDebugging` might then reach an adapter that ignores a listen-only `port` and `hostname`. Not checked; the stand check names the extensions installed.
- **PHP Debug changes its launch attributes.** The session uses only `type`, `request`, `name`, `port` and `hostname`, plus the extension's own key `testoRunId`, which PHP Debug ignores. Record the PHP Debug version of the stand check in the README.
- **A wrapper in `testo.php`** survives a kill and keeps PHP paused at a breakpoint (assumption 5).
- **A silent run without Xdebug** looks like a broken extension: breakpoints are never hit. Criterion 12 checks before the run, at the cost of one short PHP process per debug run.

## Open questions

1. **Who starts Testo: the extension, or PHP Debug?** The lead decides; the team has no software architect.
   - (A) PHP Debug only listens, and the extension starts Testo as in a plain run (map F6).
   - (B) PHP Debug starts Testo on a free port through `runtimeExecutable`, `runtimeArgs` and `${port}` (`X:out/phpDebug.js:200-216`). The extension then reads the TeamCity output from the session's output events through a debug adapter tracker.
   - (A′) is (A) on `port: 0` with `log: true`, reading the port from the «Listening on …» line (`X:out/phpDebug.js:308-311`). It depends on a log text, so it is not recommended.

   Recommended: (A). Run and Debug keep one process path for cancel, output and results, and the TeamCity lines stay out of the Debug Console. With (B), results depend on the adapter's output chunks, which do not follow line boundaries (`X:out/phpDebug.js:248-253`). Why it matters: criteria 2–10 and every row of «Changes», and the choice is hard to switch later.
2. **Join a listener the user already runs?** Recommended: no. Reuse would apply the user's `pathMappings` and `skipFiles` and would need to track sessions from activation, since VS Code lists only the active one (`API:17139`). Some listeners Xdebug cannot reach at `127.0.0.1` (a `unix://` hostname or port 0, `X:out/phpDebug.js:323-336`). The user's cost of «no» is setting `testo.debug.port` once. Why it matters: criteria 4, 13 and 14.
3. **Check for Xdebug before each debug run?** Recommended: yes, with `<testo.php> --ri xdebug` (criterion 12). Without Xdebug the run passes and no breakpoint is ever hit. Why it matters: criterion 12 and one extra PHP process per debug run.

## Test plan

| Criteria | Test |
|---|---|
| 2, 3, 4, 15 | Unit (`test/unit/debugLaunch.test.ts`): argv and environment for a whole file, a filtered method, and both in one folder (two processes); the session configuration and options; ports `9003`, `0`, `70000`, `"x"`, empty. |
| 5, 7–14 | Unit (`test/unit/debugRun.test.ts`) with fake spawner, session and messages: the session starts before the first process; two processes and two folders share it; it stops after the last process, after a run with no process, after a cancel; a session that starts stopping between two processes starts no second one; a session that starts stopping during a process kills it and marks its started tests errored with the criterion 9 message, also when the fake process exits before the session-end event; a cancel followed by a session end resets the tests instead (criterion 10); the Xdebug check runs once per distinct interpreter of two folders and names the failing one; each check's message text and that no process starts (criteria 11, 12 including «cannot start», 13 naming the port and setting, 14). |
| 1 | Extension test (`test/extension/`): `debugProfile` from the extension's API has the kind `Debug`. |
| 6, 4, assumptions 3 and 4 | Stand check with PHP Debug and Xdebug installed, on `V:test/fixtures/workspace`: a breakpoint in the first test of `tests/CalculatorTest.php` stops the run; after Continue the Test Explorer shows the results; with `xdebug.mode=off` and `xdebug.client_port=9000` in `php.ini`, and again with `XDEBUG_CONFIG=client_port=9000` in VS Code's environment, the breakpoint still stops; Stop in the debug toolbar while the run waits at the breakpoint marks that test errored (criterion 9); the installed extensions are listed in the check's note; with PHP Debug disabled, the button of criterion 11 opens it in the Extensions view; an unsaved edit is saved by a debug run only when a Run profile run saves it too. |

## Task slices (build order)

| # | Slice | Criteria | Needs |
|---|---|---|---|
| S3.1 | Debug profile, arguments and environment, the session and its lifecycle, results, the setting; stand check: a breakpoint stops the run | 1–10, 15 | #485 on `main`; Q1, Q2 |
| S3.2 | The checks before a run | 11–14 | S3.1; Q3 |
