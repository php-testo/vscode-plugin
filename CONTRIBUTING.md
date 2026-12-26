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

The extension tests start a real VS Code on `test/fixtures/workspace`, a small Testo project, with the PHP of
`TESTO_PHP`, or `php` from the `PATH` when it is not set. On Windows, when `php` on the `PATH` is a `.bat` file, set
`TESTO_PHP` to the path of `php.exe`.

`npm run build` bundles the extension into `dist/`.

## Checks

A pull request needs the same checks green as CI runs:

```bash
npm run lint             # eslint
npm run typecheck        # tsc --noEmit, strict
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

## Packaging

```bash
npm run vsix                                   # production bundle, then testo-vscode.vsix
code --install-extension testo-vscode.vsix     # install it into VS Code
```

The package holds the esbuild bundle, its two WASM files, the icons, the README, the changelog and the licences. It
carries no `node_modules`, since the bundle already contains every runtime dependency.

## Continuous integration

`.github/workflows/ci.yml` runs on every push to `1.x` and on every pull request:

1. `check`, on Ubuntu and Windows: `npm ci --ignore-scripts`, lint, typecheck, unit tests, `composer install` in the
   fixture project, and the extension tests (under `xvfb-run` on Linux).
2. `package`, on Ubuntu, after both checks pass: `npm run vsix`, uploaded as the `testo-vscode-<commit>` artifact.

The same run on your machine, in this order:

```bash
npm ci --ignore-scripts
npm run lint
npm run typecheck
npm test
composer install --working-dir=test/fixtures/workspace
npm run test:extension
npm run vsix
```

## Releasing

Releases go through [release-please](https://github.com/googleapis/release-please). `.github/workflows/release.yml`
runs on every push to `1.x`:

1. `release-please` keeps one release pull request open, «chore(1.x): release <version>». It takes the version
   from the conventional commits since the last release (`feat` a minor version, `fix` and the rest a patch, a
   breaking change a major one; 0.1.0 while there is no release yet) and writes it into `package.json`,
   `package-lock.json` and a new section of `CHANGELOG.md`: features, bug fixes, performance, reverts,
   dependencies and CI (`release-please-config.json`). Commits of other types are left out of the changelog.
   Do not edit `CHANGELOG.md` by hand or add an «Unreleased» section to it: the commit subjects are the changelog.
2. When that pull request is merged, the same workflow creates the GitHub release and its tag, the bare version without a
   `v` (`0.1.0`, `0.2.0`). Then `ci` checks and packages the tagged commit as CI does, and `publish` checks that
   `package.json` holds the released version, attaches that one VSIX to the GitHub release and sets the release notes
   to its `CHANGELOG.md` section. Then `open-vsx` and `marketplace` publish the same VSIX to Open VSX and to the Visual
   Studio Marketplace (publisher `Testo` in both).

Neither store reads tags: both take the version from `package.json` inside the VSIX. A rerun of a failed Release run
passes over a version a store already has.

The workflow holds no store token: both stores take the run's GitHub OIDC token through Trusted Publishing (`ovsx
publish --trusted-publishing`, `vsce publish --oidc`). Azure DevOps retires the global personal access tokens the
Marketplace took on 2027-01-27. Each store trusts this workflow once, set up by an owner of the publisher `Testo` with
the repository owner `php-testo`, the repository `vscode-plugin`, the workflow `release.yml` and no environment:

- Visual Studio Marketplace: <https://marketplace.visualstudio.com/manage/publishers/Testo>, Trusted Publishing, a new
  policy.
- Open VSX: <https://open-vsx.org/user-settings/trusted-publishers>, a trusted publisher for the extension
  `Testo.testo-vscode` (one per extension; the namespace owner registers it, and the extension must already have a
  version).

Renaming the workflow file needs both set up again.

To release:

1. Read the open release pull request: its version and changelog section. Edit the section only through new commits on
   `1.x`: release-please rewrites the pull request on every push.
2. Merge it. Only the person who owns the release merges it. Wait for the Release run to pass.
3. Check the extension's page in both stores after their checks finish (the Marketplace takes a few minutes; its
   publisher page is <https://marketplace.visualstudio.com/manage/publishers/Testo>).

The first release pull request starts from `bootstrap-sha` in `release-please-config.json`: its 0.1.0 section lists
the commits after it, above the text written by hand that `CHANGELOG.md` held before (release-please adds the title
and the heading). Later releases start from the previous release.

Rollback: a published version cannot be replaced in either store, so a bad release is undone by the next one. Land the
fix, or a `revert` of the bad commits, and merge the next release pull request; installed copies update to it.

