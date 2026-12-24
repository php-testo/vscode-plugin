# Spec S10: Docker Compose and path mapping

| | |
|---|---|
| Version | 0.4 (#527: criterion 13's kill script without `--`, which dash and busybox read as a pid; criterion 8 quotes the echoed command; assumption 7: a prefix that joins its arguments (`ssh`) runs no test, kept for later, Q7. 0.3, review round 2: a staging folder in every prefixed run, Infection's coverage copy staged, the process group stopped, files copied back, PHP's own arguments, a Windows host without mappings) |
| Date | 2026-12-24 |
| Status | Approved |
| Approved by | the lead, under the person's delegation: v0.3 on 2026-12-23 (#499, note rev 10), v0.4 on 2026-12-24 (#527, note rev 5) |
| Item | #499, amended by #527 (parent #490); map `docs/feature-map.md` row F9, slice S10, §1.1, §1.6 |

Prefixes:

| Prefix | Source |
|---|---|
| `P:` | IDEA plugin repo root `github.com/j-plugins/testo-plugin` @ `24f4fb0` |
| `K:` | `P:src/main/kotlin/com/github/xepozz/testo/`; `KI:` is `K:infection/` |
| `PS:` | `P:src/phpstorm/kotlin/com/github/xepozz/testo/phpstorm/` |
| `OT:` | `P:src/openideTest/kotlin/com/github/xepozz/testo/openide/` |
| `T:` | Testo `github.com/php-testo/testo` @ `87e0b160`; `F:` is `T:core/Output/Teamcity/Teamcity/` |
| `V:` | this extension, `main` @ `8583115` |
| `X:` | PHP Debug extension `xdebug.php-debug` 1.40.1, as published on the VS Code Marketplace; `X:` paths are inside that package |
| `API:` | `@types/vscode` 1.100 `index.d.ts` |
| `S3:` `S5:` `S6:` `S7:` `S9:` | the approved specs `docs/specs/s3-debug.md` v0.3, `s5-reports.md` v0.4, `s6-coverage.md` v0.3, `s7-run-history.md` v0.5, `s9-mutation.md` v0.3 |

## Goal

A project whose PHP runs in a container (Docker Compose without Dev Containers, or any wrapper command) runs its Testo tests from VS Code as a local one does: results land on the discovered items, failures link to the host files, reports, coverage and mutation results open on the host, and Cancel stops PHP in the container.

## Scope

**In scope:** a command prefix in front of PHP; path mappings between host and container; mapping every path that crosses the process boundary both ways: the Testo script, `--config`, the working directory, report and coverage targets, test locations, stack frames, `testoReport` paths, coverage file names, Infection's executable, inputs, filters, outputs and mutated files; a staging folder in the working directory for the pid file and for outputs the container cannot reach; stopping a run in the container; engine settings without variables; `extensionKind`.

**Out of scope, kept for later (not dropped):**
- Debug through a prefix (map F6, F9): Xdebug in the container must reach PHP Debug on the host (`xdebug.client_host`) and PHP Debug needs its own `pathMappings` (`X:package.json:270-273`). A new «later» map row; until then criterion 22 (Q4).
- An interpreter picker as in PhpStorm (map F9), and SSH report copy-back (`PS:tests/run/TestoReportTarget.kt:25-39`): with a prefix the user names the command.
- A prefix that joins its arguments into one command string (`ssh host …`, map F9): it needs every argument quoted for the remote shell (assumption 7, Q7). Meanwhile a Remote-SSH window reaches an SSH host (assumption 6).

## Assumptions

1. **The project is mounted.** The working directory and the Testo script are inside a mapped folder, or at the same path when no mapping is set, so the files the extension reads on the host (`existsSync`, discovery) are the files PHP runs.
2. **Testo prints absolute in-process paths:** `locationHint` is `file://<file>` or `php_qn://<file>::\<fqn>` (`F:Formatter.php:573-582`); stack frames carry PHP's own file names (`F:TeamcityLogger.php:57-76,400-415`); `testoReport` gives an absolute `path` and a `relativePath` only inside the working directory (`F:Formatter.php:405-427`). Testo has no option to print paths relative to a root (`T:bridge/symfony-console/src/Command/Run.php:85-196`).
3. **The container side is POSIX:** mapping container paths start with `/`, and a `sh` exists there (criterion 9).
4. **Checked on Windows 11 with Docker 29.8.2 and Compose 5.5.1 (review round 1):** `docker compose exec -T` passes piped stdio and PHP's exit code; it passes no host variable; without `-w` PHP runs in the image's `WORKDIR`; killing the client, even its whole process tree, leaves PHP running in the container, and its output keeps arriving. Linux and macOS hosts are not checked.
5. **The client runs on the host** with the host working directory as `cwd`, so `docker compose` finds `compose.yaml` from there upwards.
6. **Remote windows.** In Remote-WSL, Remote-SSH and Dev Containers the extension runs where the workspace is (criterion 23); a container on that remote host needs S10 there as it does locally.
7. **The prefix passes the argument list through unchanged**, as `docker compose exec`, `docker exec` and `podman exec` do. A prefix that starts a new container (`docker compose run`, where PHP is PID 1) runs tests, but its Cancel ends at criterion 14. A prefix that joins its arguments into one string for a remote shell (`ssh`) runs no test: that shell splits criterion 9's script, so the pid file is not written and `shift` or `exec` fails (checked 2026-12-24 by running the joined string in dash and bash).

## Current state

- **Process.** `spawn(settings.php, [executable, ...testoArguments], { cwd })`, no shell, inherited environment (`V:src/vscode/testRunner.ts:95,147`). A `testo.php` value with spaces is one file name, so `docker compose exec -T app php` cannot be set today. A start failure advises «Set testo.php to the PHP interpreter.» (`V:src/vscode/testRunner.ts:141`).
- **Host paths in the command.** The script and `--config` are absolute host paths (`V:src/vscode/runPaths.ts:16-17`; `V:src/testo/commandLine.ts:40`); the script is checked on the host (`V:src/vscode/testRunner.ts:82-88`). `--path` is relative to the working directory (`V:src/testo/commandLine.ts:137,154-162`); `--filter` has no path (`:145-152`).
- **Locations in.** A hint's file becomes a test id through `normalizePath` (`V:src/testo/locationHint.ts:29-76`; `V:src/testo/runReader.ts:179-185`); an unknown file gets a new item with `Uri.file` (`V:src/vscode/testTree.ts:44-55`). Stack frames become `Uri.file(frame.path)` (`V:src/vscode/testRunner.ts:281-288`). A container path matches no discovered item.
- **Settings.** Seven `testo.*` settings, scope `resource`, read in `V:src/vscode/settings.ts:16-40`; no prefix, mapping or `extensionKind` (`V:package.json:26-32,132-185`).
- **Approved specs leave containers to S10.** Run folders live under the host's workspace storage (`S5:` criterion 5); report, coverage and Infection flags carry `<run folder>/p<N>/…` host paths (`S5:` 1–2, `S6:` 2, `S9:` 1, 6); `S5:` (risk, line 107) and `S6:` (scope) defer mapping here.
- **IDEA maps through the PHP plugin's interpreter** both ways (`PS:PhpToolLauncher.kt:44-52`): out the script and report and coverage targets (`PS:tests/run/TestoReportTarget.kt:50-61`); back hints (`PS:tests/TestoTestLocator.kt:49-53`), stack traces (`K:tests/TestoStackTraceParser.kt:65-71`), `testoReport` mapped, then raw, then `relativePath` (`K:tests/console/TestoReportStore.kt:222-236`), coverage files to the first mapping that lands on an existing file (`K:coverage/TestoCoverageSourcePaths.kt:7-18`), mutated files (`K:infection/TestoMutationService.kt:147`). Infection's filters are built as the interpreter spells them (`KI:TestoInfectionArguments.kt:61-72,89-107`).
- **IDEA stages only what the script reads** (`PS:PhpToolLauncher.kt:57-76`): into `.idea/testo/staging`, else `<cwd>/.testo-staging`, with a `.gitignore` of `*` (`:138-141,153`). A report output the interpreter cannot reach is left out of the run (`PS:tests/run/TestoReportTarget.kt:59-60`; `OT:TestoLaunchCommandTest.kt:103-115`).

## Acceptance criteria

Every setting is read from the process's workspace folder. «Mapped» means: the mapping whose side is the longest prefix of the path at a `/` boundary wins (host sides compared after `normalizePath`, case-insensitively on a Windows host; container sides as written); a path under no mapping is passed unchanged. «Under a prefix» means `testo.commandPrefix` is not empty.

### Settings

1. When the extension activates, it shall contribute `testo.commandPrefix` (string array, default `[]`) and `testo.pathMappings` (array of `{ "host": string, "container": string }`, default `[]`), scope `resource`; `host` is absolute or relative to the workspace folder (Q1, Q2). The description of `testo.commandPrefix` shall say that the prefix must pass its arguments on unchanged, as `docker compose exec` does, and that `ssh` does not (assumption 7, Q7).
2. If a mapping has an empty `host`, or a `container` that does not start with `/`, then the extension shall ignore that entry and show once per settings change «testo.pathMappings: entry <n> is ignored: <reason>.»

### Command

3. When a run starts under a prefix, the extension shall start each Testo process as the prefix's first element with the arguments: the rest of the prefix, the wrapper of criterion 9, the value of the setting `testo.php` as written, PHP's own arguments as written (`S3:` criterion 2, `S6:` criterion 5, S11's `testo.phpOptions`), the mapped script, then Testo's arguments; with `${containerCwd}` in any prefix element replaced by the mapped working directory; the host working directory stays the client's `cwd`.
4. When no prefix is set, the extension shall start processes as today, with paths mapped as in criterion 5.
5. When the extension builds a command, it shall send the mapped script and the mapped `--config`, and `--path` relative to the working directory as today.
6. If `testo.pathMappings` is not empty and the working directory or the script is under no mapping, or a prefix is set on a Windows host with no mappings (assumption 3), then the extension shall start no process for that folder and show «<path> is not under any entry of testo.pathMappings.» (with no mappings: «Set testo.pathMappings: a Windows path cannot reach the container.»)
7. If a prefix is set, mappings are set and no element contains `${containerCwd}`, then the extension shall run and show once per settings change «testo.commandPrefix has no ${containerCwd}: Testo runs in the container's default directory.»
8. When a process starts under a prefix, the line that echoes the command shall show the whole command, prefix and wrapper included, quoted for a POSIX shell: an element that is empty or holds a character other than a letter, a digit or one of `_@%+=:,./-` is written in single quotes, each `'` in it as `'\''`, so that the line pasted into `sh` runs the same argument list (e.g. `sh -c 'echo $$ > "$1"; shift; exec "$@"' testo /app/.testo-staging/<run id>/p1.pid php …`).
9. When a process starts under a prefix, the extension shall wrap PHP as the argument elements `sh`, `-c`, `echo $$ > "$1"; shift; exec "$@"`, `testo`, the mapped pid file, then `env` and one `<name>=<value>` per variable when there are any, then `<php>` and the rest (no shell on the host, so no quotes around the script), the pid file being `<working directory>/.testo-staging/<run id>/p<N>.pid` (criterion 18) (Q6).
10. If the prefix's client cannot start, then the extension shall show «Could not start <first element>: <reason>. Check testo.commandPrefix.»
11. While a prefix is set, the extension shall pass every variable it sets for a process (`S6:` criterion 5 `XDEBUG_MODE=coverage`, and any later setting such as S11's `testo.env`) inside the wrapper as `env <name>=<value>…` before PHP, so they reach PHP in the container (Q4). Without a prefix they stay in the process's environment as today: the extension cannot see a wrapper inside `testo.php`, which must pass them on itself.
12. While a prefix is set, the `S6:` criterion 27 module probe shall run as `<prefix> <testo.php> -m` with the same `${containerCwd}` rule.

### Stopping

13. When the user cancels a run under a prefix, the extension shall run the prefix, with criterion 3's `${containerCwd}` replacement, followed by `sh`, `-c`, `kill -TERM -"$1" 2>/dev/null || kill -TERM "$1"`, `testo`, `<pid>` for each running process whose pid file exists (its process group first, so Infection's workers stop too; the process alone when it leads no group; no `--` before the negative pid, because dash and busybox read a `--` after the signal as a pid), then end its client, and shall wait at most 10 seconds for the process's output to close.
14. If a process's output has not closed 10 seconds after a cancel, then the extension shall stop reading it, end the run, and show «Testo may still be running in the container (pid <pid>).», without « (pid <pid>)» when no pid file was written; S9's criterion 9 for an Infection process reads this as «not confirmed».

### Paths back

15. When a test location, a stack frame or a failure's `File:` line names a file, the extension shall map it to the host before it builds a test id, a `Uri` or a frame.
16. When Testo announces a report, the extension shall try, in order: a path under the process's container staging folder, as the same relative path under `<run folder>/p<N>/`; the mapped `path`; `path`; `<working directory>/<relativePath>`; and, under a prefix, shall not apply the freshness rule to any report, since the container's clock wrote it (amends `S5:` criterion 7).
17. When the extension reads a coverage report, it shall map each absolute file name and each source root to the host before the rules of `S6:` criteria 8–12.

### Staging

18. When a process starts under a prefix, the extension shall first create on the host `<working directory>/.testo-staging/<run id>/p<N>/` and `.testo-staging/.gitignore` with `*`; when the process gets report, coverage or Infection output paths (`S5:` 1–2, `S6:` 2, `S9:` 1, 6) and the run folder is under no mapping, it shall send paths under that `p<N>/`, mapped, instead (Q3).
19. When such a process has closed its output, the extension shall copy its staged files into `<run folder>/p<N>/` before the run's reports are read, then delete them, its `p<N>/` and its pid file, then each of `<run id>/` and `.testo-staging/` that is left empty (except the `.gitignore`).
20. If copying a staged file fails, then the extension shall show «Could not copy <file> from .testo-staging: <reason>.» and read the reports it has.
### Infection, recording, Debug, remote

21. When Infection runs over a run (`S9:` criteria 4, 6, 7, 18), it shall run under the same prefix and wrapper, with its executable and every source path of `--filter` mapped to the container, its outputs staged as in criteria 18–19, its coverage copy (`S9:` criterion 6) made under `.testo-staging/<run id>/p<N>/infection/<ms>/coverage/` and passed mapped when the run folder is under no mapping, then deleted, not copied back, once Infection has exited (kept while `S9:` criterion 9 has not confirmed the stop), and each mutant's file mapped back to the host for the tree and the archive (`S9:` criterion 26).
22. While a prefix is set, the Debug profile (`S3:`) shall start no process and show «Debugging through testo.commandPrefix is not supported yet.»
23. The manifest shall declare `"extensionKind": ["workspace"]` (Q5; `API:8261-8275`).
24. When a run uses a prefix or mappings, `run.json` (`S7:` criterion 3) shall record the prefix, the mappings, the echoed command of criterion 8 and both the host and the container working directory of each process, and the process-start event of `output.log` the same command and both directories (amends `S7:` criteria 1 and 3); `tests.txt` keys stay host-relative (`S7:` criterion 4).
25. If deleting a staged file or folder fails, then the extension shall leave it and show once per run «Could not remove <path> from .testo-staging: <reason>. If the container runs as root, add -u <uid>:<gid> to testo.commandPrefix.» (criterion 19)

## Changes

| Module | Change |
|---|---|
| `package.json` | `testo.commandPrefix`, `testo.pathMappings`; `extensionKind` (criteria 1, 23). |
| new `src/testo/pathMapping.ts` | No `vscode` import: validation, both directions, the folder check of criterion 6 (criteria 2, 5, 6, 15–17). |
| `src/testo/commandLine.ts` | Prefix, `${containerCwd}`, wrapper with `env`, echo, the kill command (criteria 3, 4, 7–9, 11–13). |
| new `src/testo/staging.ts` | The staging plan, report lookup and cleanup as data (criteria 16, 18–20, 25). |
| `src/testo/locationHint.ts`, `runReader.ts` | Map before `normalizePath` (criteria 15, 16). |
| `src/vscode/settings.ts`, `testRunner.ts` | Settings, messages, the staging folder before each start, cancel with timeout, copying back, Debug refusal (criteria 2, 6, 10, 13, 14, 18–20, 22, 25). |
| S6, S7, S9 modules once built | Criteria 17, 21, 24. |

## Risks

- **No `sh` in the container** (a distroless image): every run fails with the client's own error; the user wraps PHP in a prefix of their own. Q6 names the alternative.
- **A file the container sees under a symlink** (`/var/www` → `/app`) comes back under the other name; the user maps both.
- **A killed VS Code** leaves `.testo-staging/<run id>` and a PHP process behind; criterion 19 runs only after a close.
- **A `XDEBUG_MODE` set in the image** is replaced by the `env` of criterion 11 only for the variables the extension sets.
- **Container clocks** may differ from the host's; no report under a prefix gets the freshness rule (criterion 16), so a stale report from an earlier run in a mapped folder counts as written.
- **Root in the container on a Linux host** writes root-owned files and folders into the mount; the host user can copy them but may not delete them (criterion 25 advises `-u`). Docker Desktop hosts are not affected (assumption 4).
- **Infection's workers** stop with it only when the wrapped process leads its process group (criterion 13); otherwise they run until their own tests end, and `S9:` criterion 9 confirms only the main process. The stand check shows which.
- **A wrapper inside `testo.php`** without a prefix gets the variables in its own environment and must pass them into the container itself (criterion 11).

## Open questions

1. **The prefix as a string array with a `${containerCwd}` placeholder?** Recommended: yes, e.g. `["docker","compose","exec","-T","-w","${containerCwd}","app"]`. A string would need shell splitting; the working directory differs per folder. `${cwd}` is not used because VS Code tasks give it another meaning. Why it matters: criteria 1, 3, 7.
2. **Mappings as an array of `{host, container}`, not PHP Debug's object of server path → local path (`X:package.json:270-273`)?** Recommended: yes: both directions are explicit and a relative `host` follows the workspace folder. Why it matters: criteria 1, 2 and S11's form.
3. **Stage outputs in `<working directory>/.testo-staging/` when the run folder is not mapped, and copy them back?** Recommended: yes. This departs from IDEA, which stages only inputs and runs without an unreachable report (`PS:tests/run/TestoReportTarget.kt:59-60`); the run folder sits in VS Code's storage, which no container mounts, so IDEA's way would lose every report, coverage and mutation result under a prefix. Why it matters: criteria 16, 18–21, 25.
4. **Variables through the wrapper as `env name=value`, and Debug under a prefix refused until the «later» row?** Recommended: yes to both. Variables of the client do not reach the container (assumption 4); `env` keeps their meaning (`XDEBUG_MODE` overrides `xdebug.mode`, `S3:` assumption 3), which a `-d` argument would not. Debug needs Xdebug to reach the host and PHP Debug's own mappings. Why it matters: criteria 11, 22, a new map row.
5. **Declare `extensionKind: ["workspace"]`?** Recommended: yes; it states what remote windows need instead of relying on VS Code's default, which the typings do not name. Why it matters: criterion 23.
6. **Stop PHP in the container through a `sh` wrapper that records its pid, and `kill -TERM` its process group (else the process) through the prefix on cancel?** Recommended: yes: killing the client leaves PHP running (assumption 4), so a run would hang until the tests end and Infection could never stop. Alternatives: a `testo.stopCommand` setting the user writes, or accepting the hang. Why it matters: criteria 9, 13, 14, `S9:` criterion 9.
7. **Keep `ssh`-style prefixes for later, and only name the limit in the setting's description?** Recommended: yes. Supporting them means quoting every argument for the remote shell: a second way to build the command, which the stand check would have to cover. A Remote-SSH window already reaches an SSH host (assumption 6). Detecting `ssh` by name would miss wrappers that call it. Why it matters: criterion 1, assumption 7, map F9.

## Test plan

| Criteria | Test |
|---|---|
| 1, 2, 7 | Unit (`test/unit/pathMapping.test.ts`): valid and invalid entries, relative and absolute `host`, a Windows host; the warnings of criteria 2 and 7 once for one settings value and again after a change. |
| 5, 6, 15, 17 | Unit on the mapper: longest prefix both ways, a path under no mapping, `/app2` against `/app`, drive and folder case on Windows; the folder check of criterion 6, a prefix on a Windows host without mappings; the folder plan starts no process in either case. |
| 3, 4, 8–12 | Unit (`test/unit/commandLine.test.ts`): argv for `OT:TestoLaunchCommandTest.kt:89-100`'s case with the extension's paths and the wrapper as separate elements; the echoed line of criterion 8 for that case, with an empty element and an element with `'`; `-d` arguments between `testo.php` and the script; `${containerCwd}` in two folders; no prefix; mappings without a prefix; Xdebug and PCOV under a prefix; the probe; the start error text. |
| 13, 14 | Unit on the cancel plan with a fake clock: the kill command per process with `${containerCwd}` replaced and its script equal to criterion 13's string, a closed output, a timeout, the message with and without a pid. |
| 15, 16 | Unit (`test/unit/runReader.test.ts`, `resultPlacement.test.ts`): the recorded output `V:test/fixtures/output/s2.1-one-data-set.txt` with `/w` mapped to the fixture folder places every result on its discovered item; a frame; a staged `testoReport`, a mapped one, a raw one. |
| 18–20, 25 | Unit (`test/unit/staging.test.ts`) with fake files: the folder made before a run without outputs; mapped and unmapped run folder; a failed copy; a failed delete with one notice per run; two processes of one run; cleanup order; Infection's coverage copy deleted, not copied back. |
| 1, 22, 23 | Unit: the Debug refusal; `package.json` declares `extensionKind`, and the description of `testo.commandPrefix` names `ssh`. |
| 21, 24 | Unit in the S7 and S9 modules with mapped fixtures, once built. |
| 3, 13, 15, 19 | Stand check on Windows and Linux: `test/fixtures/workspace` in a `php:8.x-cli` Compose service mounted at `/app`, prefix `["docker","compose","exec","-T","-w","${containerCwd}","app"]`, mapping `{ "host": ".", "container": "/app" }`: Run all marks every discovered item, a failure links to the host file, the HTML report opens, `.testo-staging` is gone after the run, Cancel during a slow test stops PHP in the container; on Linux also a mutation run with `--threads=4` cancelled, with `ps` in the container showing no worker left, once on a Debian `php:8.x-cli` image (dash) and once on an Alpine one (busybox `sh`). |

## Task slices (build order)

| # | Slice | Criteria | Needs |
|---|---|---|---|
| S10.1 | Settings, mapper, the staging folder with the pid file and its cleanup, prefixed command with wrapper, cancel, results and failures on host items, Debug refusal, `extensionKind`; stand check without reports | 1–10, 13–15, 18, 19, 22, 23, 25 | S1 on `main` |
| S10.2 | Reports and coverage through a container: report lookup, coverage names, staged outputs copied back, variables through the wrapper, the probe, `run.json` | 11, 12, 16–20, 24 | S10.1; S5.1, S6.1, S7 built |
| S10.3 | Infection through a container | 21 | S10.2; S9 built |
