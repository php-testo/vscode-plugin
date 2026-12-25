# Changelog

## [0.2.0](https://github.com/php-testo/vscode-plugin/compare/v0.1.0...0.2.0) (2026-12-25)


### Features

* **docker:** Infection's command, path mapping, staging and stop through testo.commandPrefix (S10.3) ([8673a20](https://github.com/php-testo/vscode-plugin/commit/8673a2003672a3568a8f740fbfc61b8f41a65e4b))
* **docker:** run Infection through testo.commandPrefix with staging and a container stop (S10.3) ([9ed6f90](https://github.com/php-testo/vscode-plugin/commit/9ed6f9054be2cd2323769e5c6d0bfa3c57f493d9))
* **editor:** place the generated Testo test method at IDEA's anchor (S8.2, part) ([c351615](https://github.com/php-testo/vscode-plugin/commit/c351615e6c3cc36c172c80d4ad9f52ccbce6d7d4))
* **editor:** snippet bodies and the use rule of the Testo completion items (S8.2, part) ([257f4a8](https://github.com/php-testo/vscode-plugin/commit/257f4a8f2fe3677825482afbf0f04d1be7e1725c))
* **editor:** tell a Testo file and the class body where test snippets go (S8.2, part) ([9bc5acc](https://github.com/php-testo/vscode-plugin/commit/9bc5accfc402d7859c5ec9e5085e30034fb5c106))
* **editor:** Testo snippets in completion and the Generate Testo Test Method source action (S8.2) ([ddde286](https://github.com/php-testo/vscode-plugin/commit/ddde28606b9b764a114a96e19b3137df4e31f9a0))
* **editor:** Testo test files carry a «T» badge in the Explorer ([aeecf91](https://github.com/php-testo/vscode-plugin/commit/aeecf91950239a0d3e738dac3b5e1b810472a9c8))
* **editor:** Testo: New Test… creates a test in a folder, Testo: New Test for Class the test of a class ([239e705](https://github.com/php-testo/vscode-plugin/commit/239e705b94021971f86e47f1bfd6b77b8f90fd7b))
* **form:** edit run configurations and profiles in a form, as PhpStorm's Run Configurations dialog ([ebca915](https://github.com/php-testo/vscode-plugin/commit/ebca915620b780de6fa53fd9784e5ea63853201c))
* **form:** edit the coverage settings in the run configuration form ([e3a1216](https://github.com/php-testo/vscode-plugin/commit/e3a1216ce519de80ac07c8bcd18a85e473ec995c))
* **history:** Repeat Run and Mutate of a run of a named configuration use that configuration ([00e3877](https://github.com/php-testo/vscode-plugin/commit/00e3877c74d2c59a981518259770b1951d7d326f))
* **launch:** run a testo launch configuration with the named profile it names ([a252c88](https://github.com/php-testo/vscode-plugin/commit/a252c8811484b262130df4de5f1baf92724f465c))
* **launch:** run the Testo test at the cursor from Run and Debug ([4355b80](https://github.com/php-testo/vscode-plugin/commit/4355b80a003df2b4ca0c28f434e0fc6fd42081c3))
* **launch:** start Testo from Run and Debug with launch configurations of type testo ([28f3f0d](https://github.com/php-testo/vscode-plugin/commit/28f3f0d432b3da78e04224163488cf5b4650a4fc))
* **mutation:** a mutant's tooltip lists the tests that cover its lines ([ec2e2d0](https://github.com/php-testo/vscode-plugin/commit/ec2e2d0ac5ebe527d81e09b20781708fe2d94f54))
* **mutation:** Apply Mutation and Revert Mutation write a mutant into its file and take it out again ([b9efcaf](https://github.com/php-testo/vscode-plugin/commit/b9efcafcccd25f5bf64135e1afe631e42e97a5ba))
* **mutation:** archive a mutation run beside its Testo process and read it back (S9.1, part) ([35c38b6](https://github.com/php-testo/vscode-plugin/commit/35c38b68f477446f5eaa11e64047341cb4ea447d))
* **mutation:** Ignore This Statement puts // [@infection-ignore-all](https://github.com/infection-ignore-all) above a mutant's statement ([71525e7](https://github.com/php-testo/vscode-plugin/commit/71525e712d767a198acce2ba5a445c8fe48d3d46))
* **mutation:** keep a Testo run whose mutation run is going out of cleanup and Clear (S9.1, part) ([3970a51](https://github.com/php-testo/vscode-plugin/commit/3970a515ef7702f30d833d7f076a9d24824138ba))
* **mutation:** mutants in the editor: a gutter mark per line with the worst status, escaped code underlined, and a hover and Code Actions that reveal, rerun, apply or ignore them ([7026284](https://github.com/php-testo/vscode-plugin/commit/70262849768c7b5fc0b3bf665a108a07e134af28))
* **mutation:** Mutate This File and Mutate This Folder in the editor and Explorer menus ([831f557](https://github.com/php-testo/vscode-plugin/commit/831f557367e4af14b8c5a23a01a5ed848822ea8a))
* **mutation:** Mutate, Mutation Runs… and Open Mutation Report on a run in the panel and the history ([e3d7168](https://github.com/php-testo/vscode-plugin/commit/e3d71684ae481bc6b9fb3de078b05b76cc70d4ab))
* **mutation:** Mutation Options… in the Mutations view opens the run configuration form at the Mutation section ([00e3877](https://github.com/php-testo/vscode-plugin/commit/00e3877c74d2c59a981518259770b1951d7d326f))
* **mutation:** Mutation profile runs the tests with coverage, then mutation-tests each passing process ([2afd5b0](https://github.com/php-testo/vscode-plugin/commit/2afd5b0d4e38ae09c5468a782c2e3c1066a6f6c4))
* **mutation:** Mutations view to browse a mutation run's mutants by file, mutator or status, with diff and output ([5d3e2eb](https://github.com/php-testo/vscode-plugin/commit/5d3e2eb0c4a348a99bce5dce54f67f6c58cc01cb))
* **mutation:** read Infection's TeamCity stream and text log, and score the run (S9.1, part) ([1cea16b](https://github.com/php-testo/vscode-plugin/commit/1cea16b3ca5c2864f02a3db12384b966b8f03181))
* **mutation:** readiness, the Infection binary, its arguments and the coverage copy (S9.1, part) ([18cbe3b](https://github.com/php-testo/vscode-plugin/commit/18cbe3b290324d7623752221a4775fe2f389d703))
* **mutation:** Rerun Mutants, Rerun Escaped Mutants and Rerun Mutation Testing in the Mutations view ([fb8fcea](https://github.com/php-testo/vscode-plugin/commit/fb8fceaa27f43ec0f432bfc45d490e157b828153))
* **mutation:** run Infection, stop its process tree and keep an unconfirmed stop (S9.1, part) ([efcbd96](https://github.com/php-testo/vscode-plugin/commit/efcbd9676e912adc01583595d0b47622c7adde8b))
* **mutation:** start a mutation run of a Testo process and keep or discard it (S9.1, part) ([95443b4](https://github.com/php-testo/vscode-plugin/commit/95443b46b6dea8765db87eda48517bd86d50d8ef))
* **mutation:** Tests of a mutant lists the tests that killed or covered it and runs the covering ones, Copy Mutation ID copies the hashes ([8b8be4a](https://github.com/php-testo/vscode-plugin/commit/8b8be4a57ff9f3f65b90dea2167351b94877f8a2))
* **mutation:** the mutation report opens in a tab, or the browser as testo.reports.openIn says, with Copy Path in its title ([831f557](https://github.com/php-testo/vscode-plugin/commit/831f557367e4af14b8c5a23a01a5ed848822ea8a))
* **profiles:** filter arguments, the type rule and profile settings over the folder (S11.1) ([e73545a](https://github.com/php-testo/vscode-plugin/commit/e73545ac30d1734e55c05ea8e6157a967a06ee0e))
* **profiles:** read testo.profiles from the user and workspace lists, label and diff them (S11.1) ([0f20548](https://github.com/php-testo/vscode-plugin/commit/0f2054843227b002f035f61bf00f0e5bc2d924d4))
* **profiles:** run named profiles from testo.profiles in Run, Debug and Coverage, with testo.env and testo.phpOptions (S11.1) ([31b33ad](https://github.com/php-testo/vscode-plugin/commit/31b33ad808e2e8bc7fc241c99957a6d7782713ca))
* **run:** Testo: Run with Arguments… runs a workspace folder with arguments of your own, and a testo task type runs Testo in a terminal ([2aa8e99](https://github.com/php-testo/vscode-plugin/commit/2aa8e992b72ff748bfe526089e446a02a0f52271))


### Bug Fixes

* **docker:** Infection's staging keeps .gitignore and leaves nothing behind; no stop without a container pid (S10.3) ([0c5adc2](https://github.com/php-testo/vscode-plugin/commit/0c5adc23dfa3f2922a4e1562e6ee2e9d7028f0db))
* **editor:** Generate Testo Test Method skips anonymous classes and unclosed method bodies, unglues {} (S8.2) ([dc56c28](https://github.com/php-testo/vscode-plugin/commit/dc56c280fdab25064e91c1d43aee154cff7fe677))
* **editor:** put a new use after the leading declare statements and file docblock (S8.2) ([b1b5578](https://github.com/php-testo/vscode-plugin/commit/b1b5578d18cbc6891e5dbbe507658128bc867534))
* **history:** a run's end spares the run the panel shows, not only itself ([d66620c](https://github.com/php-testo/vscode-plugin/commit/d66620c46aac98836ccefec03081852b2079beb6))
* **history:** cap what an import unpacks; lock the run before it moves into runs/ ([59bf6fc](https://github.com/php-testo/vscode-plugin/commit/59bf6fc3c3c8b1f4531bb8cc3c8f2a5c0de2c99a))
* **history:** refuse a replay during a run without a folder; reveal only a shown replay ([ab797fa](https://github.com/php-testo/vscode-plugin/commit/ab797fae828b470a78681bcea42f1575c0640acc))
* **history:** Repeat Run names the workspace folder of a scope that is not open (S7 criterion 17) ([30854bd](https://github.com/php-testo/vscode-plugin/commit/30854bd36176546031bff2c80b2e8379f121ce30))
* **mutation:** release the inputs on every failed start or clean-up; no kill after a late close (S9.1) ([2112da2](https://github.com/php-testo/vscode-plugin/commit/2112da2bd015ca8a4a32786f7b542010ebc94040))
* **profiles:** reviewer findings 1-10 of the review of aee1877 (S11.1) ([f42105c](https://github.com/php-testo/vscode-plugin/commit/f42105c66d209adc65e021c77d3d76bfa135c070))


### Performance

* **history:** index the keys a run holds once, at load ([572ae7b](https://github.com/php-testo/vscode-plugin/commit/572ae7b2793599009f796c88b4c20f93b547cd13))


### Continuous Integration

* **release:** count the published 0.1.0 as released, so the next release is 0.2.0 ([6562b92](https://github.com/php-testo/vscode-plugin/commit/6562b9281c1fa24e1888f2c7dfd31c309a00a4b8))
* **release:** release through release-please, tags without the v prefix ([3f4756c](https://github.com/php-testo/vscode-plugin/commit/3f4756ce6782e7e3acabc4a5727cbc2ea8673aae))
* **release:** start the 0.1.0 changelog after the internal Infection commits ([cc355cc](https://github.com/php-testo/vscode-plugin/commit/cc355ccf45fa4ec48fc6547177004348748db1bd))

## 0.1.0 (2026-12-24)

The first preview (alpha) release, published by `Testo` as `Testo.testo-vscode` on the Visual Studio Marketplace and
Open VSX.

### Features

* start in Testo projects only (a `testo.php`, `testo/testo` in Composer, or Testo installed in `vendor`); in another
  PHP project show no Testo view or menu entry, and start once Testo appears there
* discover Testo tests by Testo's rules: test classes, methods and functions, benchmarks, inline tests, data providers
  and their data sets
* read suite locations and plugins from the Testo configuration file
* run all tests, a file, a class, a method, a function or one data set from the Test Explorer, the editor gutter or the
  Explorer context menu
* run or debug the tests of the open file from the run button of the editor title
* show each result on its test item: status, failure message (with a diff when Testo sends expected and actual
  values), the failed assertion's line and the stack trace
* show the latest run in a Testo view in the bottom panel: a tree of the run with its counters and verdict
* leave tests hidden in the Test Explorer out of a run
* debug any test item with Xdebug through PHP Debug: a Debug profile with its own listening session
  (`testo.debug.port`)
* run any test item with coverage: a Coverage profile that fills VS Code's coverage view and gutter from Testo's
  Cobertura report (`testo.coverage.*`)
* read Clover and coverage-xml reports too, and the coverage reports `testo.php` announces; filter a file's coverage
  by the test that covers it, and show a «N covering tests» lens above methods and functions
* follow edits across files: rebuild the files that inherit from, use or take data from a changed one, and follow
  folders created, deleted or renamed; warn once about a class declared in two files
* run a group, a suite or the config file from a CodeLens
* write, open and announce the reports of every run, with report buttons in the Testo view
* keep a folder per run with its output, tests and `run.json` manifest, cleaned up by `testo.history.keep`
* list the archived runs in a Testo History view: replay one into the Testo view, repeat it, keep, lock or drop it,
  and clear the history
* export a run as a zip and import one back, and reveal a run's folder
* show a «Show history» lens above each test an archived run holds
* open the file `testo` as PHP, and warn on `#[Group]` names the command line cannot select
* run Testo in a container through `testo.commandPrefix` (for example `docker compose exec`) with
  `testo.pathMappings`: results, failures and stack frames map back to the host files, and Cancel stops PHP in the
  container
* with `testo.php` empty, run the PHP of DEVSENSE PHP Tools, else of `php.executablePath`,
  `php.validate.executablePath` or `php.debug.executablePath`, else `php` on the `PATH`; the Testo output channel names it
* package the extension as a VSIX (`npm run vsix`)

### Continuous integration

* check the extension on Ubuntu and Windows and build the VSIX on every push to `main` and every pull request
* publish a tagged version `v*` to Open VSX and attach the VSIX to a GitHub release, for the upload to the Visual
  Studio Marketplace
