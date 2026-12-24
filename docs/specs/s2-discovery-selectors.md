# Spec S2: full test discovery and selectors

| | |
|---|---|
| Version | 0.3 (#510: criterion 20 and the lifecycle preamble follow PHP's getPrototype(), as Testo does) |
| Date | 2026-12-24 |
| Status | Approved |
| Approved by | the lead `vscode-plugin-lid`, under the person's delegation in #483, on 2026-12-23: «S2 v0.2 … approved as written» (#487); v0.3 approved by the lead `vscode-plugin-lid-2`, under the person's delegation, 2026-12-24 (#510, note rev 5) |
| Item | #487 (parent #483); map `docs/feature-map.md` rows F1–F3, E4, slice S2 |

Prefixes:

| Prefix | Source |
|---|---|
| `P:` | IDEA plugin repo root `github.com/j-plugins/testo-plugin` @ `24f4fb0` |
| `K:` | `P:src/main/kotlin/com/github/xepozz/testo/` |
| `BL:` | `P:src/test/testData/baseline/` |
| `T:` | Testo `github.com/php-testo/testo` @ `87e0b160` |
| `D:` | Testo docs `github.com/php-testo/php-testo.github.io` @ `552ddbb`, folder `docs/` |
| `V:` | this extension, branch `feat/skeleton` @ `bfc99b6` (#485, not yet on `main`) |

## Goal

Every test that Testo runs appears in the Test Explorer before the first run, at the line that declares it: data sets, inline tests and benches, Rector fixtures, inherited tests and the tests of a class-level `#[Test]`. Every item runs exactly what it shows, no more. Groups, suites and the config file can be run from the editor.

## Scope

**In scope:** the discovery rules of Q1; a workspace index (class parents, traits, providers, groups); static items for providers, data sets, inline tests and benches; inherited tests; Rector cases; items created from run output; selectors with coordinates, `--type` and `--suite`; groups as `TestTag`s; CodeLens for `#[Group]`, `SuiteConfig` and `ApplicationConfig`.

**Out of scope:** the inspection of `#[Group]` names (S8); a group picker in settings (S11); debug (S3); coverage (S6); following classes in `vendor/`.

## Assumptions

1. **Results attach by `locationHint`.** The hint tail is Testo's `TestIdentity::fqn()` verbatim, coordinates included (`T:core/Output/Teamcity/Teamcity/Formatter.php:552-582`). An item id is the normalised hint path, `::`, the tail, and for some items `@<kind>`, as today (`V:src/testo/locationHint.ts:51-63`); «id» below means this whole string. A `file://` hint (a case of free functions) maps to the file item (`Formatter.php:581`).
2. **Inherited tests are reported under the concrete class and its file** (`T:core/Core/Context/Identity/TestIdentity.php:55`; `T:core/Core/Definition/CaseDefinitions.php:67`). Not yet seen in a real run; S2.3's exit check confirms it.
3. **Testo accepts `method:i` and `method:i:0`** for the inline tests and benches of a method with two or more such attributes (one attribute runs and reports as the method itself, `T:plugin/inline/src/Internal/InlineInterceptor.php:50-53`), (`T:plugin/inline/src/Internal/InlineInterceptor.php:73-77`), and `Rule::fixture:0:N` for Rector (`T:bridge/rector/src/Testing/Internal/Middleware/RectorFixtureInterceptor.php:67-77`). S2.2's exit check confirms it.
4. **The index covers the workspace's PHP files outside `vendor/`.** A parent in `vendor/` is not followed; its tests appear after a run (criterion 14).
5. **The naming convention is on** for a suite when `new NamingConventionPlugin(` (any namespace prefix) appears in that `SuiteConfig`'s `plugins` or in the `plugins` of the root config file's own `ApplicationConfig`, never of a required module's (`T:core/Application/Config/ApplicationConfig.php:34-42`; `T:core/Application/Config/SuiteConfig.php:30-32`). It covers the files under that suite's `location`, resolved as in assumption 6. Its `caseSuffix`, `testPrefix` and `allowPrivate` are read when literal, else `Test`, `test`, `false` (`T:plugin/convention/src/NamingConventionPlugin.php:56-72`). It is not a default plugin (`T:core/Application/Config/Plugin/SuitePlugins.php:18-25`).
6. **Testo scans only each suite's `location`** (`T:core/Application/Internal/SuiteFactory.php:70-72`); with no `suites` the location is `tests` (`T:core/Application/Config/ApplicationConfig.php:36-41`). The extension reads a location given as a literal list or as `new FinderConfig(...)` with literal `include` and `exclude` (named or positional), where a path is a string literal or `__DIR__ . '<literal>'`; it resolves relative paths against the directory Testo runs in (`V:src/testo/workingDirectory.ts:24-40`; Testo resolves them against `getcwd()`) and `__DIR__` against the config file's directory, and applies `exclude` (`T:core/Application/Config/SuiteConfig.php:30-36`). It follows a `require`/`include` of a literal path one level deep, in both shapes: a file that returns a list of `SuiteConfig`, and a file that returns `new ApplicationConfig(...)` read through `->suites`, whose `plugins` Testo then drops (`D:intro/configuration.md:163-184`). Any other form takes the whole workspace (Q5). With no config file (no `testo.config` and no `testo.php` in the run directory), the location is `tests` under the run directory (`T:bridge/symfony-console/src/Command/Base.php:115-125`).

## Current state

- **Discovery** reads top-level and namespace-level classes and functions of one file, never a parent class or trait (`V:src/discovery/findTests.ts:36-53`). Attribute arguments are not kept (`:122-131`); `yield`/`return` are not read.
- **Rules** follow IDEA for methods (`V:src/discovery/testoRules.ts:34-50`) and functions (`:53-55`); abstract classes are left out (`:63`); an ancestor's `#[Test]` is not seen.
- **Ids** are `path[::symbol][::member][:coordinates]` (`V:src/testo/locationHint.ts:51-63`). The tree is flat: file → class → method, file → function (`V:src/vscode/testTree.ts:119-138`).
- **Updates.** Created and changed files and unsaved edits rebuild that file with `children.replace` (`:83-103,119-138`); a delete removes only the item of that exact path (`:87-93,141-143`), so a deleted directory leaves its files.
- **Selectors.** `filterOf` builds `Class::member` (`V:src/testo/commandLine.ts:76-82`); no `--type`, `--suite` or `--group`. All filtered targets of one folder share one process (`:55-57`).
- **The runner strips data-set coordinates** (`V:src/vscode/testRunner.ts:53,255-261`), so a data-set item reruns its whole method.
- **Results** with coordinates become children of their method; a result with no item is dropped, which drops Rector fixtures and inherited methods (`V:src/vscode/testTree.ts:29-55`; `V:src/vscode/testRunner.ts:198-211`). `testSuite` and `testType` are not read (`V:src/testo/runReader.ts:5-39`).
- **Baseline tests** check only the names per file and two gutter positions (`V:test/unit/baseline.test.ts:213-226`); they expect no items for `AbstractBaseTest` (`:139`), where IDEA shows two items with three gutter markers (`BL:gutter.txt:8-10`).

## Acceptance criteria

### Discovery, one file (Q1 answered «Testo's rules»)

Criteria 1–12 and 19–21 apply only to files under a suite location (assumption 6), and never list a method that carries, directly or through its prototype (criterion 20), an attribute extending `LifecycleAttribute` (`#[BeforeTest]`, `#[AfterClass]` …): Testo's default lifecycle plugin removes those from the tests (`T:plugin/lifecycle/src/Internal/LifecycleInterceptor.php:58-77`). A child made from an attribute carries its kind in its id (`…::m:p:d@test`, `…::m:i:0@inline`, `…::m:i:0@bench`), because Testo sends the same tail for all three and tells them apart only by `testType` (`T:core/Output/Teamcity/Teamcity/Formatter.php:524-535`).

1. When a non-abstract class carries `#[\Testo\Test]`, the extension shall list as tests its public methods, its parents' and its traits' included, that declare a `void` or `never` return type (`T:plugin/test/src/Internal/TestoAttributesLocatorInterceptor.php:38-61`).
2. When a method of a non-abstract class or a free function carries `#[\Testo\Test]`, the extension shall list it as a test (`T:plugin/test/src/Internal/TestoAttributesLocatorInterceptor.php:63-65,73-83`).
3. While the naming convention is on for a file (assumption 5), the extension shall list as tests the methods, its parents' and traits' included, whose name matches `^{testPrefix}[^a-z]`, public ones only unless `allowPrivate`, of each non-abstract class whose name ends with `caseSuffix` (`T:plugin/convention/src/Internal/NamingConventionLocator.php:51-71,98-101`).
4. While the naming convention is on for a file, the extension shall list as tests the free functions of that file whose name matches the same pattern (`T:plugin/convention/src/Internal/NamingConventionLocator.php:74-90`; every PHP file with a class or function is loaded, `T:plugin/test/src/Internal/TestoAttributesLocatorInterceptor.php:28-34`).
5. When a method of a non-abstract class, or a free function, carries `#[TestInline]` or `#[Bench]`, whatever its visibility, the extension shall list it as a test (`T:plugin/inline/src/Internal/InlineFinder.php:52-78`; `T:plugin/bench/src/Internal/Pipeline/BenchFinder.php:51-77`). If a method is a test of two or more kinds (`test` under criteria 1–4, `inline`, `bench`), then the extension shall list one child per kind, `…::m@test`, `…::m@inline`, `…::m@bench`, since Testo defines one case per type and runs the method in each under the same tail (`T:core/Core/Definition/CaseDefinitions.php:51-58`).
6. When a test has `#[DataProvider('name')]`, the extension shall take the provider from the method `name` of the class the test runs in, inherited methods included, else from the free function whose FQN is `name`; static or not (`T:plugin/data/src/Internal/DataProviderInterceptor.php:172-192`). When it has `#[DataProvider([X::class, 'name'])]` and `X::name` is a static method, the provider is `X::name`, with `self::class` meaning the class that declares the attribute; any other expression gives no provider (`T:plugin/data/src/DataProvider.php:24-32`).
7. When a test has two or more data attributes (`DataProvider`, `DataSet`, `DataUnion`, `DataCross`, `DataZip`, one count), the extension shall list one child `…::m:p` per attribute at its line; with one, no such child (`K:util/PsiUtil.kt:16-34`; Q4).
8. For each data set of Q2's rule, the extension shall list a child `…::m:p:d@test` at the data set's line, under the provider child when there is one, else under the test; a provider shared by several tests gives each its own children (Q2).
9. When a method or function carries two or more `#[TestInline]`, or two or more `#[Bench]`, the extension shall list one child `…::m:i:0@inline` or `…::m:i:0@bench` per attribute at its line, numbering each kind from 0 (`K:util/PsiUtil.kt:16-34`; `T:plugin/inline/src/Internal/InlineInterceptor.php:50-84`).
10. When a class carries `#[TestRectorFixtures]` in a file of a suite whose `plugins` contain `new RectorTestingPlugin(` (read as in assumption 5; not a default plugin, `D:bridge/rector.md:87`), the extension shall list the class as a case with no method children (`K:mixin.kt:101-102`).
11. When a test or its class carries `#[\Testo\Filter\Group('a', 'b')]`, the extension shall give the test the tags `a` and `b` from string literals, blanks dropped (`K:TestoAttributes.kt:11-15`).
12. If a file has syntax errors, then the extension shall list the declarations that tree-sitter parsed with no `ERROR` node inside them, and leave out the rest.

### Results

13. When a result arrives, the extension shall record its outcome on the item whose id is its hint's id plus `@<testType>`, else on the item whose id is its hint's id; a method with one `#[TestInline]` or `#[Bench]` reports under its own tail and lands on the method item (`T:plugin/inline/src/Internal/InlineInterceptor.php:50-53,76-77`).
14. When a result arrives whose `locationHint` matches no item, the extension shall create an item labelled with the TeamCity `name` under the first that exists of: the `…::m:p` item when the hint has `p:d`; the item of its `parentNodeId` node; the file item of the hint path, created if missing (`T:core/Output/Teamcity/Teamcity/Formatter.php:498-512,566-577`; `T:core/Core/Context/Identity/TestIdentity.php:107-125`).
15. When a file is re-read, the extension shall keep the items created from output whose parent item still exists.
16. When the extension creates an item from a result, it shall give the item its hint's id plus `@<testType>` (`T:core/Output/Teamcity/Teamcity/Formatter.php:498-535`).

### Selectors

17. When the user runs items, the extension shall first drop every item whose ancestor is also selected, then split the rest into the fewest Testo processes in which: items with no filter (files, directories) never share a process with filtered items; no two items share a method; all items have the same type of criterion 18. Each process gets one `--path` per item's file, `--type <t>` when that type is not «none», no `--suite`, and one `--filter <hint tail>` per filtered item, coordinates kept and only `@kind` dropped (`K:launch/TestoRunContexts.kt:358-367`). Testo ANDs the option kinds and ORs the values of one kind (`T:bridge/symfony-console/src/Command/Run.php:24-28`); a class filter selects all its cases whatever their type (`T:plugin/filter/src/Internal/FilterInterceptor.php:375-379`); and Testo keeps one data pointer per method, so a second filter on the same method would replace the first (`:383-403`).
18. When the user runs an item, the extension shall take its type from its kind alone, never from earlier results (`K:launch/TestoRunContexts.kt:329-339`):

    | Item kind | `--type` |
    |---|---|
    | data child `…::m:p` or `…::m:p:d@test`, kind child `…::m@test`, created item `…@test` | `test` |
    | inline child, kind child `…::m@inline`, created item `…@inline` | `inline` |
    | bench child, kind child `…::m@bench`, created item `…@bench` | `bench` |
    | `#[TestRectorFixtures]` class | `rector-fixture` |
    | method, function, class or file | none |

### Workspace index

19. When a class's ancestor in the workspace, at any depth, or a trait it uses carries class-level `#[Test]`, the extension shall apply criterion 1 to the class (`T:core/Common/Reflection.php:98-122`; `K:mixin.kt:53,70-74`).
20. When a method's prototype carries `#[Test]`, the extension shall list the method as a test without its own attribute. The prototype is what PHP's `ReflectionMethod::getPrototype()` returns, which Testo follows (`T:core/Common/Reflection.php:64-66`, called from `T:plugin/test/src/Internal/TestoAttributesLocatorInterceptor.php:63`; the lifecycle check does the same, `T:plugin/lifecycle/src/Internal/LifecycleInterceptor.php:67-71`): the interface method the method implements, directly or through an ancestor, else the topmost declaration of that name among its non-private ancestors; the overrides in between are skipped, and a method whose parent's declaration is private has none. Example, checked on PHP 8.4.23: with `A::t()`, `B extends A` declaring `#[Test] t()` and `C extends B` declaring `t()`, `B::t` is a test and `C::t` is not (its prototype is `A::t`); a `K::i()` whose abstract parent implements `I` with `#[Test] i()` is a test, and so is `t` in a `D extends A implements I` that only inherits `A::t()` when `I` has `#[Test] t()` (criterion 21 lists it under `D`).
21. When a concrete Testo class extends a workspace class or uses a trait whose methods are tests in that concrete class under criteria 1–5, the extension shall list each such test under the concrete class with the id `<concrete file>::<Concrete>::<method>` and the uri and range of the declaring file (assumption 2).
22. When the user runs an inherited item, the extension shall take `--path` from its id, not from its uri.
23. When an abstract class has concrete Testo subclasses in the workspace, the extension shall list it with the methods that are tests in at least one of them; when the user runs it or one of those tests, the extension shall run each test only in the subclasses where it is a test, one `--filter \Sub::method` and one `--path <subclass file>` each, never the abstract file's path, since Testo scans only the `--path` files (`T:plugin/filter/src/Internal/SuiteFilterInterceptor.php:48-55`; Q3; `K:launch/TestoRunContexts.kt:374-384`).
24. When a run ends, the extension shall give each test of an abstract class the worst outcome among its copies in the subclasses where it is a test (failed > errored > passed > skipped).
25. When a test inherits `#[Group]` from an overridden parent method, a parent class or a trait, the extension shall add those tags too (`T:plugin/filter/tests/Unit/Internal/InheritedGroupFilterTest.php:19-26`).
26. If two workspace files declare the same class name, then the index shall follow the first in path order and write one warning naming both files to the Testo output channel; class names match case-insensitively.
27. When a PHP file is created, changed, edited unsaved or deleted, the extension shall rebuild that file's items and the items of its dependants (subclasses, implementers, users of its traits and providers; for the Testo config file, every indexed file), and read no other file.
28. When a directory is deleted, created or renamed, in VS Code or on disk by another program, the extension shall remove every item under its old path (`V:src/vscode/testTree.ts:57-68`) and discover the PHP files under its new path. The `**/*.php` watcher sends nothing for a folder (`:84`), and `workspace.onDidDeleteFiles`/`onDidRenameFiles` fire only for changes made in VS Code, so a second watcher `**/*` handles non-`.php` paths.

### CodeLens

29. Above `#[Group('a', 'b')]` with at least one literal name, the extension shall show «Run group a, b»; its command starts one Testo process with `--group a --group b` and no path or filter, whatever items the tree holds, and attaches the results through a `TestRun` of its own like any run. A group with no literal name gets no lens (`K:launch/TestoRunContexts.kt:76-88`).
30. Above `new SuiteConfig('X')` with a literal first argument or `name: 'X'`, in the Testo config file or a file it reaches by `require` (assumption 6), the extension shall show «Run suite X», sending `--config <the Testo config file> --suite X`; a non-literal name, or a file the config does not reach, gets no lens (`K:launch/TestoRunContexts.kt:62-75`; `D:bridge/rector.md:90-100`).
31. Above the `new ApplicationConfig` of the root Testo config file, and of no required module, the extension shall show «Run all», sending `--config <that file>` (`K:launch/TestoRunContexts.kt:62-75`).

## Changes

| Module | Change |
|---|---|
| `src/discovery/findTests.ts`, `testoRules.ts` | Read attribute arguments, return types, `extends`, `use` of traits, provider bodies; apply criteria 1–12; read the convention from the config file. |
| new `src/discovery/workspaceIndex.ts` | Class → parent and traits, abstract classes → subclasses, providers → users, groups; per-file updates; duplicate warning. |
| `src/testo/locationHint.ts` | Ids with `:p`, `:p:d@test`, `:i:0@inline`, `:i:0@bench`; the filter drops the `@kind`. |
| `src/testo/runReader.ts` | Emit `testType` on each result. |
| `src/testo/commandLine.ts` | `--type`, `--suite`, `--group`, `--config`; the process split of criterion 17; keep coordinates. |
| `src/vscode/testTree.ts`, `testRunner.ts` | Child, inherited and output-created items; directory deletes; no coordinate stripping; tags; abstract outcomes; folder deletes, creates and renames through a second `**/*` watcher; drop the `MAY_HOLD_TESTS` pre-filter (`/test\|bench/i`, `V:src/vscode/testTree.ts:8,121`), which skips files that hold tests under criteria 3 and 19–21. |
| new `src/vscode/codeLens.ts` | Criteria 29–31. |

## Risks

- **A wrong data-set index runs a different data set than the one shown.** Q2 lists only the cases where the index is certain.
- **The extension differs from the IDEA plugin** on what is a test (Q1), and the map's decided F1 «Same rules» changes with it.
- **Reading the config file without PHP** misses suites, plugins and locations built in code (variables, functions, `require` deeper than one level); then the extension lists tests Testo does not run, or misses the convention and Rector cases (assumptions 5 and 6, Q5).
- **Indexing a big workspace.** Index in the background; list each file's own items first.

## Open questions (decided)

All five were decided as recommended by the lead on 2026-12-23 (#487); the criteria above already follow them.

1. **Whose rules: Testo's or the IDEA plugin's?** This reopens the map's decided F1 («Same rules», IDEA's). They differ: Testo takes class-level `#[Test]` methods only with `void`/`never`, static ones included; it counts `test*` methods only with `NamingConventionPlugin` configured, and then only in `*Test` classes; it has no `*TestBase` suffix and no `__`/bench exclusion (`K:mixin.kt:19,36,42-58,76-79`). Under Testo's rules the baseline's `UserTest`/`PhpUnitStyleTest` `test*` methods are no tests unless the convention is on. Recommended: Testo's rules. An item Testo never runs never gets a result, and a test Testo runs but the tree lacks shows only after a run. Why it matters: criteria 1–5, 19, 20, the ported baseline values, and map F1.
2. **Which data sets are listed before a run?** IDEA counts every `yield` and `return` depth-first (`K:util/ExitStatementsVisitor.kt:11-23`); Testo counts what the provider yields (`T:plugin/data/src/Internal/DataProviderInterceptor.php:78-80`); they differ for a loop or `return [[…], […]]`. Recommended: list a provider's data sets only when every `yield` in its body is a direct statement of the body and there is no `yield from` (then one per `yield`), or when the body has no `yield`, one `return`, and that return is an array literal with no spread (then one per element); and list each `#[DataSet(…)]` attribute. Every other data set appears after the first run (criterion 14). Why it matters: criterion 8.
3. **How are abstract cases shown?** IDEA asks for the inheritor in a popup. Recommended: list inherited tests under each concrete class (where Testo reports them) and run the abstract item through all inheritors, no popup. Why it matters: criteria 21–24.
4. **A provider level only with two or more data attributes?** Testo's result tree has no provider level: data sets hang under the test and `p:` is only in the name (`T:core/Core/Context/Identity/TestIdentity.php:107-125`; `T:core/Output/Teamcity/TeamcityPlugin.php:239-247`). Recommended: yes, as IDEA does, for a run button per attribute; criterion 14 puts results under it. Why it matters: criteria 7 and 14.
5. **How far to read the Testo config file?** Testo has no command that prints its suites. Recommended: the static reading of assumptions 5 and 6 (literals, `__DIR__ . '…'`, one level of literal `require`), and the whole workspace for anything else. The other answer, running PHP to dump the config, needs a PHP helper script shipped with the extension and a process per config change. Why it matters: assumptions 5 and 6, criteria 1–5, 10, and the risk above.

## Test plan

**Fixture:** the IDEA baseline project as PHP files under `test/fixtures/baseline/`, from `P:src/test/kotlin/com/github/xepozz/testo/baseline/BaselineFixture.kt:112-286`: `CalcTest`, `SharedProviderTest`, `CaseTest`, `Rector/SomeRector`, `Base/AbstractBaseTest`, `Base/ConcreteTest`, `functions.php`, `UserTest`, `PhpUnitStyleTest`, `stubs/TestCase.php`, `testo.php`, `src/Calculator.php`; plus a convention variant of `testo.php` (one suite with the plugin, one without), a Rector variant (a suite with a `location` and `new RectorTestingPlugin()`: the case item with no children, `--type rector-fixture`), a variant with `__DIR__ . '/tests'` and one `require` of a module config, a root that merges `(require 'modules/x/testo.php')->suites` where the module's `ApplicationConfig` lists `NamingConventionPlugin` (convention off; no «Run all» lens on the module), a run directory other than the config's, a trait with tests and groups, an interface with a `#[Test]` method, a private `#[TestInline]` method, a `#[Bench]` function, a `#[Test]` file outside every suite location, a class-level `#[Test]` class with a `#[BeforeTest]` method, an abstract base whose method is a test in only one subclass, a provider with a `yield` in a loop, and a file with a syntax error.

| Criteria | Test |
|---|---|
| 1–12 | extend `test/unit/discovery.test.ts`: the item tree (ids, ranges, tags) of each fixture file against a checked-in expected tree; where Q1 changes an IDEA result, a comment names the rule. |
| 13–16 | `test/unit/runReader.test.ts` and a tree test: the 5 cases of `BL:tree-nodes.txt`, a Rector fixture node, a suite parent, a single-inline method result on the method item, `m:0:0` results of type `test`, `inline` and `bench` on three different items, a re-read keeping created items. |
| 17, 18, 22, 23 | `test/unit/commandLine.test.ts`: the extension's own expected argv per item, checked in; the method, class, file, directory and `<no run>` contexts of `BL:run-contexts.txt` that have a matching item are mapped and must agree on path, groups and config (IDEA's class context has no filter and its method filter is the bare name, `BL:run-contexts.txt:27-61`; the extension's filters are its own expected values); two data sets of one method (two processes); a method with one of its data sets (one filter); a file item with a filtered item (two processes); a class with a `#[Bench]` method (no `--type`) and its `@bench` child (`--type bench`); an inherited item; an abstract item (one `--path` and `--filter` per subclass where it is a test). |
| 19–21, 24–28 | `test/unit/workspaceIndex.test.ts`: ancestors, traits, an interface prototype, the prototype cases of criterion 20 (`C::t` not a test, a private parent method, `D extends A implements I`), a lifecycle attribute on a prototype, abstract outcomes, inherited groups, a duplicate class, an edit, a file delete, a directory rename in VS Code, a directory deleted on disk (the `**/*` watcher event), a new directory. |
| 29–31 | `test/unit/codeLens.test.ts`: lens present and absent per case, a `SuiteConfig` in a required `suites.php` (lens with the main config's `--config`), a `SuiteConfig` in a file the config does not reach (no lens), its argv. |

**Exit checks** in the Extension Development Host with a real `vendor/bin/testo` and a loadable `testo.php` variant (each suite with a `location`; a Rector suite with `RectorTestingPlugin`), each output recorded as a fixture: S2.1 a data-set item runs only its data set; S2.2 assumption 3 (an inline child, a Rector fixture); S2.3 assumption 2 (an inherited test); S2.4 a group lens.

## Task slices (build order, one after another)

| # | Slice | Criteria | Needs |
|---|---|---|---|
| S2.1 | Baseline fixture; results side: matching by kind, created items, selectors with coordinates, types by kind, the process split | 13–18 | #485 on `main` |
| S2.2 | One-file rules: attribute arguments, return types, convention, inline and bench tests, providers, data, inline and bench children, Rector cases, own groups, syntax errors | 1–12 | S2.1; Q1, Q2, Q4, Q5 |
| S2.3 | Workspace index: ancestors, traits, interfaces, inherited tests, abstract cases, providers in other classes, inherited groups, updates | 19–28 | S2.2; Q3 |
| S2.4 | The CodeLens for group, suite and config | 29–31 | S2.3 (shares `findTests.ts`) |
