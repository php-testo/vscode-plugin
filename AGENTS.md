# AGENTS.md

A VS Code extension for the Testo PHP testing framework. The target is the behaviour of the Testo plugin for PhpStorm
(`testo-plugin`, Kotlin), as far as the VS Code API allows.

## Commands

```bash
npm install
npm run typecheck        # must be clean
npm run lint             # must be clean
npm test                 # vitest unit tests, must exit 0 (a worker error still prints «passed»)
npm run build            # esbuild bundle and the two WASM files into dist/
npm run test:extension   # a real VS Code on test/fixtures/workspace, then on test/fixtures/plain-php (no Testo)
```

- `test:extension` needs `composer install --working-dir=test/fixtures/workspace` first.
- It uses PHP from `TESTO_PHP`, or `php` from the `PATH` when `TESTO_PHP` is not set.

## Layout

| Path | Holds | Imports `vscode` |
|---|---|---|
| `src/discovery/` | PHP parsing with web-tree-sitter (`tree-sitter-php` WASM) and the Testo test rules | no |
| `src/teamcity/` | TeamCity service message parsing | no |
| `src/testo/` | the Testo contract: `php_qn` locations, command line, working directory, reading a run's output | no |
| `src/vscode/` | the Test Explorer tree, the runner and the settings | yes |
| `src/panel/model/` | the Testo panel's run model: tree, statuses, counters, verdict, timings | no |
| `src/panel/` | the panel's session, message protocol and page; `panelView.ts` is its webview view | only `panelView.ts` |
| `media/panel/` | the panel's webview: script (bundled to `dist/panel.js`), style sheet, status SVGs | no (runs in the webview) |
| `src/coalesce.ts` | a small generic helper: one run for many requests | no |
| `src/extension.ts` | activation | yes |
| `test/unit/` | vitest tests of the modules that do not import `vscode`; `test/unit/panel/dom/` runs the webview in happy-dom | |
| `test/extension/` | mocha tests that run inside VS Code | |
| `test/fixtures/workspace/` | a Testo project used by the extension tests | |
| `resources/icons/` | SVGs copied from the PhpStorm plugin | |
| `scripts/bundles.mjs` | what goes into `dist/`: the esbuild bundles and the copied files, for `esbuild.mjs` and the THIRD-PARTY-NOTICES test | |

## Rules

- Keep logic out of `src/vscode/`. Put it in a module without `vscode` and test it with vitest. `src/vscode/` only
  translates between those modules and the VS Code API.
- Strict TypeScript. No `any`. Settings and process output are checked where they enter.
- Write a failing test first. A bug fix starts with a test that reproduces the bug.
- Expected values come from Testo's real output or from the PhpStorm plugin's baselines
  (`testo-plugin/src/test/testData/baseline/`). Never recompute them the way the code does.
- Every npm package whose code or files ship in `dist/` has a section in `THIRD-PARTY-NOTICES.md`, naming it as «npm
  package [`name`](url)», with its licence text. `test/unit/thirdPartyNotices.test.ts` fails on a missing or stale one.
  Code copied from a package that does not ship says «adapted from the npm package `name`» in a comment, and its section
  says «code adapted from the npm package [`name`](url)»; the same test pairs the two.
- Repository text (code, comments, docs, commit messages) is in English.
- The feature map, with every IDEA feature, its VS Code counterpart and the build order, is in
  `docs/feature-map.md`.
