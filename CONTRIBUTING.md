# Contributing to Testo for VS Code

Read the [contributing guide of the php-testo organization](https://github.com/php-testo/.github/blob/1.x/.github/CONTRIBUTING.md)
first: it covers issues, pull requests, AI assistants and the Code of Conduct. This file adds what is specific to this
repository.

Bugs of the Testo framework itself go to [php-testo/testo](https://github.com/php-testo/testo/issues). Bugs and ideas
for the VS Code extension go here.

## Setup

You need Node.js 22 or later, and PHP 8.4 with Composer for the extension tests.

```bash
npm ci
composer install --working-dir=test/fixtures/workspace
```

On Windows, when `php` on the `PATH` is a `.bat` file, set `TESTO_PHP` to the path of `php.exe` for the extension tests.

## Checks

A pull request needs the same checks green as CI runs:

```bash
npm run lint
npm run typecheck
npm test                 # unit tests (vitest)
npm run test:extension   # a real VS Code on test/fixtures/workspace
npm run vsix             # the package builds
```

To try a change by hand, open this folder in VS Code and start **Run Extension** (F5) with a Testo project.

## Code

[AGENTS.md](AGENTS.md) holds the layout and the rules of the codebase, for people and for coding agents alike. In short:

- logic lives in modules that do not import `vscode`, with vitest tests; `src/vscode/` only translates to the VS Code
  API;
- strict TypeScript, no `any`;
- a bug fix starts with a test that reproduces the bug;
- expected values come from Testo's real output or from the PhpStorm plugin's baselines.

The behaviour follows the [Testo plugin for PhpStorm](https://github.com/j-plugins/testo-plugin). The feature map and
the specs of each slice are in [docs/](docs/).

## Commits

Use [Conventional Commits](https://www.conventionalcommits.org) (`feat:`, `fix:`, `test:`, `docs:`, `ci:`, `build:`),
with a scope where it helps (`feat(panel): …`).
