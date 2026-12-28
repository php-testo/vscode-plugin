# Changelog

## [1.4.0](https://github.com/php-testo/vscode-plugin/compare/1.3.0...1.4.0) (2026-12-28)


### Features

* **coverage:** Coverage Level auto collects branches with turbocov too when a Cobertura or Clover report is on ([d928bf8](https://github.com/php-testo/vscode-plugin/commit/d928bf83e57353c2b091ef78f40fbdc8440b51bb))
* **editor:** inside a DataProvider string, completion offers the methods of the test's class or the public static methods of the named class, and Go to Definition opens the one named ([7d9e2e8](https://github.com/php-testo/vscode-plugin/commit/7d9e2e840c4f1a130212c81eacd54922adc6a87d))
* **editor:** inside the method string of a Covers attribute, completion offers the methods of the covered class, and Go to Definition opens the one named ([d6d990a](https://github.com/php-testo/vscode-plugin/commit/d6d990a9a2d125b2a1f33d85c3c362bdea1a898c))
* **editor:** paths in #[TestRectorFixtures] are links to their fixture folders and files, completion offers folders and .php.inc fixtures, and a missing path or one outside the run directory gets Testo's warning ([f1cf8ca](https://github.com/php-testo/vscode-plugin/commit/f1cf8ca5c76d1c44217bb68d213e9b0de0ff5345))
* **history:** a run started from a CodeLens reruns in Run, Debug, Coverage or Mutation, and Rerun repeats it in the kind it last ran in ([b367d33](https://github.com/php-testo/vscode-plugin/commit/b367d33abd656442d8c6d189dfe93de51c6c27e0))
* **history:** a run started with Run with Arguments reruns with Debug, Coverage or Mutation, through its box naming that mode ([b0fd605](https://github.com/php-testo/vscode-plugin/commit/b0fd60596b8f1193161a35feaa0845cfba39d6b7))
* **mutation:** when Infection starts, after a Mutation run's tests, from Mutate or by Rerun Mutation Testing, the Mutations view comes up with that run, without taking the keyboard focus ([5adfe1d](https://github.com/php-testo/vscode-plugin/commit/5adfe1d680e7d546f3f8c13cb51922945ced4f37))
* **panel:** a run you start shows the Tests view of the Testo sidebar and the bottom panel, now named Testo Channels, without taking the keyboard focus, and every run starts with Test Results selected so the channels show the whole run ([dc7b97c](https://github.com/php-testo/vscode-plugin/commit/dc7b97c5126568f76aa0a317d81e6d89663a3900))
* **settings:** a suite, type or group picked from the suggestions of a tag field in the Settings view or the run configuration form becomes a tag at once, and a field no longer suggests the values it already holds ([783b75e](https://github.com/php-testo/vscode-plugin/commit/783b75e07597223aad831f0a9574fbcaa1fae09d))


### Bug Fixes

* **settings:** after Save As or Delete of a run preset, the Settings view's preset list shows the new or deleted file at once, also when a file watcher's read of the folder overtakes the save ([586317c](https://github.com/php-testo/vscode-plugin/commit/586317cb08756c21d4629151416d3af85170b3ea))
* **settings:** in a dark theme the Name field of the run configuration form takes the theme input colours instead of a white box, and the buttons of the form and Save As… and Delete in the Settings view draw with the theme's button border ([767a970](https://github.com/php-testo/vscode-plugin/commit/767a970a3694f49b4956b1508948ee6c1f7391fe))

## [1.3.0](https://github.com/php-testo/vscode-plugin/compare/1.2.0...1.3.0) (2026-12-27)


### Features

* **coverage:** turbocov is offered as a third coverage engine, with a setting for the paths it collects and a check that it is loaded ([334f582](https://github.com/php-testo/vscode-plugin/commit/334f582f57d04e713ea07ed561a0068540967de9))
* **editor:** every Testo config file gets «Run all» and «Run suite» lenses that run it with that file as --config, also one the folder's testo.php does not reach ([539c15e](https://github.com/php-testo/vscode-plugin/commit/539c15e485d5ba70c326e5039c3cfe45c9685d0f))
* **editor:** inside a string of a Testo Group attribute, completion offers the group names the folder's tests already use ([4e82729](https://github.com/php-testo/vscode-plugin/commit/4e82729d855679434ed6831c3825fe3b748187b9))
* **editor:** paths in FinderConfig include and exclude and in a SuiteConfig location list are links to their file or folder, with folder completion and a warning when the path does not exist ([375c645](https://github.com/php-testo/vscode-plugin/commit/375c645c76dfaf6e4a332452034d0d0fa3f6b6e5))
* **form:** in the run configuration form, Suite and Type offer the suite names of the folder's Testo config and Testo's test types, for the folder defaults and a named configuration, and still take any typed name ([a33330b](https://github.com/php-testo/vscode-plugin/commit/a33330bcd21e6642ffdf2117f8ad17996d454dbb))
* **mutation:** a click on a mutant only selects it, and a double-click or Enter opens its source with the cursor where the mutation starts ([e924603](https://github.com/php-testo/vscode-plugin/commit/e92460380604a34cc6f4b4fc2071c68241b6bd6f))
* **mutation:** a Mutant Diff view under Mutations shows what the selected mutant changes, unified or side by side, with Apply, Revert and Open Diff in Editor ([022c168](https://github.com/php-testo/vscode-plugin/commit/022c168d0db2973ddec1cd8ecfcc79209c6db369))
* **mutation:** a right-click on the number of a line with mutant marks offers Mutants on This Line…, which lists the line's mutants, their rerun, Apply and Ignore to pick from ([05eee4c](https://github.com/php-testo/vscode-plugin/commit/05eee4c5f2361957a736bb6fcd7127f9120d7f3c))
* **mutations:** an Infection Options section in the Mutations sidebar edits what to mutate, the Git base, the threads and the three Infection flags of a workspace folder in place, and Mutation Runs is shown expanded ([f22d5ac](https://github.com/php-testo/vscode-plugin/commit/f22d5ace29eb150b305d97263153c4ec64e067ea))
* **mutations:** while a run preset is active, Infection Options shows its options read-only and opens its file, and a Threads value the run cannot use is marked ([551e643](https://github.com/php-testo/vscode-plugin/commit/551e643c92bb0883c58feeb5010566112c6d7b6e))
* **settings:** on «Default» the Filter fields of the Settings view and the folder defaults of the run configuration form set the folder's types, suites, groups and excluded groups, sent when the whole folder runs with no preset active ([cfa372d](https://github.com/php-testo/vscode-plugin/commit/cfa372d8bb4543a1308af973a3fd8fcdd9bd5dff))
* **settings:** the Suites and Types filters of the Settings view offer the suite names of the folder's Testo config and Testo's test types, and still take any typed name ([4cdafae](https://github.com/php-testo/vscode-plugin/commit/4cdafaecfb2d5100ff2769e3efa4e2bbc9c0ab4b))


### Bug Fixes

* **manifest:** users see the extension as stable on the Marketplace and Open VSX, without the Preview badge ([76441df](https://github.com/php-testo/vscode-plugin/commit/76441df603d16ecb904a609373cdf96daaac29c9))
* **mutation:** a second mutation run of a workspace folder is refused while one runs there, and the running one is shown ([8bad87d](https://github.com/php-testo/vscode-plugin/commit/8bad87d22ad8cceba293a65e6bea447979f67dd5))
* **mutation:** mutants a crashed or stopped run left without a result show as Unfinished, not Running, and a rerun takes them ([20975f4](https://github.com/php-testo/vscode-plugin/commit/20975f414459d5f2939ec306a77685df24bdb593))

## [1.2.0](https://github.com/php-testo/vscode-plugin/compare/1.1.0...1.2.0) (2026-12-26)


### Features

* **coverage:** the Explorer menu offers Run Testo Tests with Coverage, and the editor title run menu of a test file offers Run Testo Tests in File with Coverage ([ab698e9](https://github.com/php-testo/vscode-plugin/commit/ab698e921de7335f09c2c27d0859c56a9391404d))
* **history:** a Rerun submenu on a history row and in the Tests view title reruns the run as a plain run, with the debugger, with coverage or with mutation ([e5284d6](https://github.com/php-testo/vscode-plugin/commit/e5284d6be8bf4dd524bd6401b47c83754e10b8a6))
* **mutation:** a collapsible Mutation Runs view under Mutations lists every kept and running mutation run, and a click shows it ([e1380b8](https://github.com/php-testo/vscode-plugin/commit/e1380b818fdd94c8515fc9887610c30c00cce18d))
* **mutation:** a mutation start that finds Infection missing or the run not ready, or Infection exiting before its first mutant, explains why and offers Check Setup and Show Output, and names a missing Testo adapter ([17b8fe2](https://github.com/php-testo/vscode-plugin/commit/17b8fe2c0fd265fabee05754f74bb1e69bd1cdc6))
* **mutation:** a right-click on a run in the Mutation Runs view pins or unpins it, opens its mutation report, reruns mutation testing of its process or selects its Testo run in History ([f1daf5c](https://github.com/php-testo/vscode-plugin/commit/f1daf5c0f2acca9013ea045042fbf9182a276e82))
* **mutation:** Mutate is offered only for Coverage and Mutation runs, which wrote the coverage it needs ([17b8fe2](https://github.com/php-testo/vscode-plugin/commit/17b8fe2c0fd265fabee05754f74bb1e69bd1cdc6))
* **mutation:** the Mutations view lists what mutation testing needs and fixes what is missing: it installs Infection with composer, creates infection.json5 and runs all tests with Mutation ([17b8fe2](https://github.com/php-testo/vscode-plugin/commit/17b8fe2c0fd265fabee05754f74bb1e69bd1cdc6))
* **panel:** Run All Tests in the Tests view toolbar is a split button that also debugs, covers, mutates or picks a named configuration, and a new Rerun split button repeats the shown run in its own mode or as a plain run, with the debugger, coverage or mutation ([0b7fbff](https://github.com/php-testo/vscode-plugin/commit/0b7fbffa57b71c1903e87ced181cf0b9624f6340))
* **presets:** Testo run configurations PhpStorm stores as .run.xml files show in the Test Explorer run menus and run with their own values, the PHP interpreter they name mapped by testo.phpInterpreters ([537fac3](https://github.com/php-testo/vscode-plugin/commit/537fac3bdb245a9b0668aebba55dba44d4c5055c))
* **settings:** a PhpStorm run preset edited in the Settings view is saved back to its .run.xml file, saved as a new preset or deleted, and leaving an edited preset asks to save it ([82cc095](https://github.com/php-testo/vscode-plugin/commit/82cc0956e5969ee5b2fd7d020e20c71a512d38e2))
* **settings:** a Preset dropdown in the Settings view makes a PhpStorm run preset active for its folder and shows its values, and the quick options become the PHP interpreter, configuration file, coverage engine and level, and the filters ([ff33049](https://github.com/php-testo/vscode-plugin/commit/ff330492b06ecce14122c53b91b97ce8346f011d))
* **settings:** each Testo lens (run, history, covering tests) can be switched off per folder, also under «Editor» in the Settings section of the Testo sidebar ([47d0a93](https://github.com/php-testo/vscode-plugin/commit/47d0a93d65c9da7d4f6249a71445e74c2f6c6ba2))


### Bug Fixes

* **form:** checkboxes of the run configuration form sit at the left of their column instead of in its middle ([d084d49](https://github.com/php-testo/vscode-plugin/commit/d084d494e12752265cc600b208607eaa0e35e021))
* **panel:** the run time's breakdown opens inside the Tests view instead of running past its right edge and cutting its values off ([4c742cc](https://github.com/php-testo/vscode-plugin/commit/4c742ccc74c201724a1f8025f8977098fef75d90))
* **run:** a PHP that cannot start is also shown as an error notification, not only in the run output ([e506f10](https://github.com/php-testo/vscode-plugin/commit/e506f10c2318a7f53d234670f3cb070eebf57560))
* **run:** tests, coverage checks, the testo task and mutation testing start when testo.php, or php on the PATH, is a .bat or .cmd wrapper ([e506f10](https://github.com/php-testo/vscode-plugin/commit/e506f10c2318a7f53d234670f3cb070eebf57560))

## [1.1.0](https://github.com/php-testo/vscode-plugin/compare/1.0.0...1.1.0) (2026-12-25)


### Features

* **history:** the run history is the History view of the Testo sidebar, no longer a view in the Testing sidebar ([5911247](https://github.com/php-testo/vscode-plugin/commit/5911247a70b014c62fd5b350c05aea1533ed096e))
* **panel:** a right-click on a test, a data set, a class or a file in the Tests view reruns it with Run, Debug, Coverage, Mutation or a named profile, and offers Jump to Source and Show Output ([b350b4a](https://github.com/php-testo/vscode-plugin/commit/b350b4a78129acec1eeaa50495fa076f1e80eaf2))
* **panel:** the latest run's tree, summary and a toolbar row are the Tests view of the Testo sidebar, and the bottom Testo panel shows only the output ([64426cb](https://github.com/php-testo/vscode-plugin/commit/64426cb1b41af638706c92df4e614e7978be5be7))
* **settings:** a Settings section in the Testo sidebar edits the main options of a workspace folder in place ([e6e7698](https://github.com/php-testo/vscode-plugin/commit/e6e76989595209584cba6cf4f180c664aff86413))


### Bug Fixes

* **discovery:** a copy of testo.php that a tool writes no longer rediscovers every test, and files.exclude hides files when the suites cannot be read ([43ab130](https://github.com/php-testo/vscode-plugin/commit/43ab13013e50965901176a16326ab3f3411a21f5))
* **discovery:** suites written as new FinderConfig(include: [...]) are read, so copies in tool folders such as .trunk no longer show up as tests ([3110af3](https://github.com/php-testo/vscode-plugin/commit/3110af37a665f5fe1af0c5be0387f1772d79cfa1))

## [1.0.0](https://github.com/php-testo/vscode-plugin/compare/v0.1.0...1.0.0) (2026-12-25)


### Features

* **docker:** run mutation testing in a container through testo.commandPrefix, with staging and a container stop ([ce753e1](https://github.com/php-testo/vscode-plugin/commit/ce753e10feb7170be109f3c9269e6c28c14690fa))
* **editor:** Testo snippets in completion and the Generate Testo Test Method source action ([a8fe087](https://github.com/php-testo/vscode-plugin/commit/a8fe087478f1e3b468bacd26aabd30ab133e3459))
* **editor:** Testo test files carry a «T» badge in the Explorer ([e254b90](https://github.com/php-testo/vscode-plugin/commit/e254b90e62d015cef1644be6869eeb011a442c84))
* **editor:** Testo: New Test… creates a test in a folder, Testo: New Test for Class the test of a class ([1535036](https://github.com/php-testo/vscode-plugin/commit/15350368be30d3fda64d1c616b3a0cf196e86906))
* **form:** edit run configurations and profiles in a form, as PhpStorm's Run Configurations dialog ([27c3fec](https://github.com/php-testo/vscode-plugin/commit/27c3feca6bb4ceb7e2bf51baf05b41411276c50c))
* **form:** edit the coverage settings in the run configuration form ([c38317e](https://github.com/php-testo/vscode-plugin/commit/c38317eb22938fbf3c45dd6a9bc56a33119a7899))
* **history:** Repeat Run and Mutate of a run of a named configuration use that configuration ([dc94ee8](https://github.com/php-testo/vscode-plugin/commit/dc94ee8825f4fb46cd682109b9b09a460a47ae7d))
* **launch:** run a testo launch configuration with the named profile it names ([71c7add](https://github.com/php-testo/vscode-plugin/commit/71c7add841942294bc045c4fc6fb3732a863f3fd))
* **launch:** run the Testo test at the cursor from Run and Debug ([639a846](https://github.com/php-testo/vscode-plugin/commit/639a846b28019df094beda808a90a78af2fe4d73))
* **launch:** start Testo from Run and Debug with launch configurations of type testo ([4353f69](https://github.com/php-testo/vscode-plugin/commit/4353f698a631f369c51773252c8719528591c1a3))
* **mutation:** a mutant's tooltip lists the tests that cover its lines ([58cdf9d](https://github.com/php-testo/vscode-plugin/commit/58cdf9d769a68674614f6f462cc12a82184c39fc))
* **mutation:** Apply Mutation and Revert Mutation write a mutant into its file and take it out again ([934379c](https://github.com/php-testo/vscode-plugin/commit/934379c02bc5aeecaba952b25444a5890f6fef17))
* **mutation:** Ignore This Statement puts an infection-ignore-all annotation above a mutant's statement ([b214316](https://github.com/php-testo/vscode-plugin/commit/b214316df637112dd964aeae6a5b808f4a2175a6))
* **mutation:** mutants in the editor: a gutter mark per line with the worst status, escaped code underlined, and a hover and Code Actions that reveal, rerun, apply or ignore them ([5550a58](https://github.com/php-testo/vscode-plugin/commit/5550a587e4834e5736a9ffa374978b2718d85b17))
* **mutation:** Mutate This File and Mutate This Folder in the editor and Explorer menus ([7c29007](https://github.com/php-testo/vscode-plugin/commit/7c29007c9842f48481cf4bd92b1e5f2abe48d37a))
* **mutation:** Mutate, Mutation Runs… and Open Mutation Report on a run in the panel and the history ([688f0cb](https://github.com/php-testo/vscode-plugin/commit/688f0cba75bfc7fe44c112047d6de02290b1a840))
* **mutation:** Mutation Options… in the Mutations view opens the run configuration form at the Mutation section ([dc94ee8](https://github.com/php-testo/vscode-plugin/commit/dc94ee8825f4fb46cd682109b9b09a460a47ae7d))
* **mutation:** Mutation profile runs the tests with coverage, then mutation-tests each passing process ([c3fe3c4](https://github.com/php-testo/vscode-plugin/commit/c3fe3c4fe2e12b19c87bb5899ed4010da8f4b452))
* **mutation:** Mutations view to browse a mutation run's mutants by file, mutator or status, with diff and output ([3df81d3](https://github.com/php-testo/vscode-plugin/commit/3df81d377e8c0dfd8199ce35e5eb528adb3ad96f))
* **mutation:** Rerun Mutants, Rerun Escaped Mutants and Rerun Mutation Testing in the Mutations view ([22d1da9](https://github.com/php-testo/vscode-plugin/commit/22d1da97e32d9a9271cc1257f5182d74d9af1676))
* **mutation:** Tests of a mutant lists the tests that killed or covered it and runs the covering ones, Copy Mutation ID copies the hashes ([347610d](https://github.com/php-testo/vscode-plugin/commit/347610d10d61ffee5d9624e8c386cb1c081f2312))
* **mutation:** the mutation report opens in a tab, or the browser as testo.reports.openIn says, with Copy Path in its title ([7c29007](https://github.com/php-testo/vscode-plugin/commit/7c29007c9842f48481cf4bd92b1e5f2abe48d37a))
* **profiles:** run named profiles from testo.profiles in Run, Debug and Coverage, with testo.env and testo.phpOptions ([1ae3f57](https://github.com/php-testo/vscode-plugin/commit/1ae3f578b82e4f26a444e4c52db58e2b89e8c439))
* **run:** Testo: Run with Arguments… runs a workspace folder with arguments of your own, and a testo task type runs Testo in a terminal ([84a85f9](https://github.com/php-testo/vscode-plugin/commit/84a85f94c5a7922c2ae499afcf9c535bff474607))


### Bug Fixes

* **history:** a run's end spares the run the panel shows, not only itself ([0b51c48](https://github.com/php-testo/vscode-plugin/commit/0b51c48f9bf0ab8fb26e495e4b97c84b871ac0b5))
* **history:** cap what an import unpacks; lock the run before it moves into runs/ ([5b01174](https://github.com/php-testo/vscode-plugin/commit/5b011745c95d8c9d79611949a82490492902a3d4))
* **history:** refuse a replay during a run without a folder; reveal only a shown replay ([77aaa58](https://github.com/php-testo/vscode-plugin/commit/77aaa581754c46fce402778c9c438c2385853f06))
* **history:** Repeat Run names the workspace folder of a scope that is not open ([d4cc595](https://github.com/php-testo/vscode-plugin/commit/d4cc595d27ea277aba747bd38179a617575fce19))


### Performance

* **history:** index the keys a run holds once, at load ([095db1f](https://github.com/php-testo/vscode-plugin/commit/095db1fd2fb3955996b9bfebe69b71385ebd2d3f))


### Miscellaneous Chores

* release 1.0.0 ([9bc2510](https://github.com/php-testo/vscode-plugin/commit/9bc25109b09082a4346efcb778d3c468015ebc34))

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
