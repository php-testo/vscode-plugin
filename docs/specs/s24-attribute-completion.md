# Spec S24: completion and links in Testo attribute arguments

| | |
|---|---|
| Version | 0.1 |
| Date | 2026-12-28 |
| Status | Approved |
| Approved by | the lead, under the person's delegation, 2026-12-28 (#777): «S24 v0.1 approved, under the person's full delegation (project overlay), with the recommended answers. Q1: find the class through the existing discovery workspace index; vendor classes are not offered (a «later» row if asked). Q2: yes, warn on a fixture path outside the run directory with Testo's words. Q3: yes, offer only *.php.inc files and folders.» |
| Item | #777 |
| Amends | none: `S19:` 5–8 and `S20:` 10–12 cover other places; S24 reuses their helpers |

Prefixes:

| Prefix | Source |
|---|---|
| `T:` | Testo `github.com/php-testo/testo` @ `aa5911c0` |
| `P:` | `internal/path` 1.4.0, as installed in `test/fixtures/workspace` |
| `K:` | IDEA plugin `github.com/j-plugins/testo-plugin` @ `922ffea` |
| `V:` | this extension, `1.x` @ `e57d7ed` |
| `S19:` `S20:` | `docs/specs/s19-config-lenses.md` 0.3, `s20-filters-and-group-names.md` 0.3 |

## Goal

The person asked (#777, paraphrased): complete the method name in `#[Covers(Grader::class, 'methodName')]`, look at what other Testo attributes an editor can help with, and give the Rector rule testing attribute completion and links to its folders and files. The lead set the scope on 2026-12-28 from the attribute survey on the item: `Covers` and `DataProvider` method names, and `TestRectorFixtures` paths. IDEA has none of this (assumption 6): all of S24 goes beyond it.

## Scope

**In scope:** method names in `#[Covers]` and in `DataProvider` (the attribute, and `new DataProvider(…)` inside `#[DataCross]`, `#[DataZip]`, `#[DataUnion]`): completion and Go to Definition. Paths in `#[TestRectorFixtures]`: completion, links, a missing-path warning.

**Out of scope («later» rows in the feature map):** `Bench` callables, `DataSet` keys, `VCR` cassettes; a warning on a method that does not exist; classes outside the index (`vendor/`, files `testo.include` leaves out); a provider of a free function test. The class argument of `#[Covers]` is the PHP extension's.

## Assumptions

1. A class name resolves as discovery resolves it: the file's namespace and its class `use` statements (`V:src/discovery/nameScope.ts:50-62`).
2. The class lookup is the workspace index that discovery already keeps (Q1). With the default `testo.include` it holds every PHP file of the folder less `vendor/`, `node_modules/`, `.git/` (`V:package.json:1889-1900`, `V:src/vscode/treeWatch.ts:81-85`), and it follows unsaved edits (`V:src/vscode/treeWatch.ts:38-45`).
3. Testo takes a `Covers` method through `ReflectionMethod`, so any method the class has, declared, from a trait or inherited, in any visibility (`T:plugin/codecov/src/Internal/CoverageFilter.php:117-119,154-161`); a class, trait, interface or enum (`T:plugin/codecov/src/Covers.php:81-87`).
4. Testo resolves `DataProvider('name')` on a method against the class the test runs in, any visibility, not abstract (`T:plugin/data/src/Internal/DataProviderInterceptor.php:172-192`). `[X::class, 'm']` must be callable from the attribute (`T:plugin/data/src/DataProvider.php:29-33`), so a public static method; discovery already reads it so (`V:src/discovery/declarations.ts:7-13`).
5. A `TestRectorFixtures` path is relative to the folder of the rule's file, or absolute, and must stay inside Testo's working directory; a folder yields its `*.php.inc` files, a file is taken as it is, a missing path is skipped without a word (`T:bridge/rector/src/Testing/TestRectorFixtures.php:14-17,39-45`, `T:bridge/rector/src/Testing/Internal/FixtureResolver.php:43-66`, `T:bridge/rector/src/Testing/Internal/Middleware/RectorFixtureInterceptor.php:171-176`).
6. IDEA registers no completion or reference contributor for any attribute argument (none in `K:src/main/resources/META-INF/plugin.xml` or `testo-php.xml`); its data provider index serves the gutter only (`K:src/main/kotlin/com/github/xepozz/testo/index/TestoDataProviderUtils.kt`).
7. Like `#[Group]` completion (`V:src/discovery/groupCompletion.ts:18-39`), S24 works in any PHP file of a folder where Testo is found, whatever the suite's plugins.

## Current state (from the code)

- Completion inside an attribute exists only for `#[Group]` names: `V:src/vscode/editorHelpers.ts:39,68-82` over `V:src/discovery/groupCompletion.ts:18-39`, which finds the string at the caret (`:42-50`) and resolves the attribute's class (`:53-75`).
- S19 paths: entries only of `FinderConfig` and `SuiteConfig` (`V:src/discovery/configPaths.ts:28-47`); the directory and segment at the caret (`:67-79`), candidates (`:88-93`), Testo's missing-path words (`:96-98`), links and missing paths (`:140-152`). The VS Code side checks again when files appear or go and reveals a folder (`V:src/vscode/configPaths.ts:26-70,98-100`).
- The index is private to the test tree (`V:src/vscode/testTree.ts:29`); its symbol table finds a class by name (`V:src/discovery/symbols.ts:21-51`), and `methodsOf` gives a class's own, trait and inherited methods once each (`V:src/discovery/hierarchy.ts:34-47`), each with its name line (`V:src/discovery/declarations.ts:32-34`).
- Enums are never read (`V:src/discovery/declarations.ts:46,77-81,98`).
- Discovery reads `'name'` and `[X::class, 'name']` of `#[DataProvider]`, `self::class` and `static::class` as the declaring class (`V:src/discovery/declarations.ts:246-264`); a `new DataProvider(…)` inside `#[DataCross]` is not read (`:217-243`).
- Discovery knows `TestRectorFixtures` (`V:src/discovery/testoRules.ts:9,114-116`); nothing in the editor reads its arguments.

## Acceptance criteria

1. When the caret is inside the string of the method argument (second, or named `method`) of `#[Covers(X::class, '…')]`, and the index holds the class, trait, interface or enum X, the extension shall offer the names of the methods X has, declared, from its traits and inherited, each once, sorted, replacing the string's content.
2. When the user asks for the definition (Ctrl+click, F12) of a method name in that string that X has, the extension shall go to the method's name in the class or trait that declares it.
3. If the class argument is not `<name>::class`, or the index does not hold X, then the extension shall offer no method and give no definition, and show no error.
4. When the caret is inside the string argument of `DataProvider('…')` on a method, as an attribute or as `new DataProvider('…')` inside `#[DataCross]`, `#[DataZip]` or `#[DataUnion]`, the extension shall offer the methods of the class that declares the test method, declared, from its traits and inherited, less the test method itself.
5. When the caret is inside the method string of `DataProvider([X::class, '…'])`, the extension shall offer the public static methods of X; `self::class` and `static::class` name the class that declares the test method.
6. When the user asks for the definition of a method name of criterion 4 or 5 that the class has, the extension shall go to it as in criterion 2.
7. When the caret is inside a string argument of `#[TestRectorFixtures(…)]`, the extension shall offer the folders and the `*.php.inc` files under the typed prefix, resolved against the folder of the file, or as written when absolute (Q3).
8. While such a path exists inside the folder's run directory, the extension shall make it a link that opens the file or reveals the folder in the Explorer, as `S19:` 5 does.
9. If such a path inside the run directory does not exist, then the extension shall show the warning «File or directory not found: <resolved path>» on the string, checked again when files appear or go, as `S19:` 7 does.
10. If such a path resolves outside the folder's run directory, then the extension shall show a warning with Testo's words: «Cannot resolve absolute path `<path>` against `<run directory>`: path does not start with the given directory.» (`P:src/Path.php:261-267`), and no link (Q2).

## Changes

| Module | Change |
|---|---|
| `src/discovery/declarations.ts` | Read enums as kind `enum`, with their methods and traits; tests stay classes only (criterion 1). |
| `src/discovery/attributeMethods.ts` (new) | The string at the caret in `Covers` or `DataProvider`, the class it names and the methods to offer, each with its file and line, over a `SymbolTable` (criteria 1–6). |
| `src/discovery/configPaths.ts` | Entries of `#[TestRectorFixtures]` as a new list kind with the file's folder as base, `*.php.inc` files only, and the outside-check against the run directory (criteria 7–10). |
| `src/vscode/testTree.ts` | Give the index's symbol table to the editor helpers. |
| `src/vscode/editorHelpers.ts` | A completion provider and a definition provider for method names (criteria 1–6). |
| `src/vscode/configPaths.ts` | The new entries get the S19 links, completion and warnings; the outside warning (criteria 7–10). |
| `docs/features.md` | «Writing tests»: the method names and the fixture paths. |

## Risks

- A class the index does not hold gets nothing (criterion 3); with a narrow `testo.include` that may be most of `src/`. Q1's other way covers it at more cost.
- Enums in the symbol table can bring a new «declared twice» warning for an enum declared in two files: right, but new.
- Criterion 4 offers the methods of the declaring class; a provider that only a subclass declares, for a test inherited from an abstract base (assumption 4), is not offered, though Testo takes it.
- The user's PHP extension may also answer a definition request in the string; VS Code then shows both.

## Open questions

1. **Find the class through the workspace index, composer PSR-4, or the PHP language server?** Recommended: the index (assumption 2): it is already in memory, follows edits, and `methodsOf` knows traits and parents. PSR-4 would read `composer.json` and the class's file on each request and reach `vendor/`, but finds no parent or trait without more reads; the language server depends on which PHP extension is installed. Why it matters: which classes criterion 3 leaves out, and the size of S24.1. A choice that is hard to undo: the lead decides (the team has no architect).
2. **Warn on a path outside the run directory (criterion 10)?** Recommended: yes, since Testo then fails the case with a `LogicException` (`T:bridge/rector/src/Testing/Internal/FixtureResolver.php:53`). Why it matters: criterion 10 and its test.
3. **Offer only `*.php.inc` files, or every file?** Recommended: `*.php.inc` and folders, as a folder scan takes only those; another file can still be typed and is linked. Why it matters: criterion 7 and its test.

## Test plan

| Criteria | Test |
|---|---|
| 1–3 | `test/unit/attributeMethods.test.ts`: methods of a class, a trait, an enum, a parent's not overridden, an imported and an aliased name; nothing for a missing class or a string class argument; the definition's file and line. |
| 4–6 | The same file: the provider string as an attribute and nested in `DataCross`; `[X::class, '…']` offers public static methods only; `self::class`. |
| 1 | `test/unit/workspaceIndex.test.ts`: an enum is read with its methods; no test comes from it. |
| 7–10 | `test/unit/configPaths.test.ts`: `TestRectorFixtures` entries against the file's folder, an absolute path, `*.php.inc` and folders offered, missing and outside paths. |
| 1, 2, 7–9 | `test/extension/editorHelpers.test.ts` and `configPaths.test.ts` in CI: `Covers(Grader::class, '')` offers `grade` and goes to it in `src/Grader.php`; a fixture folder link, its completion and a missing-path warning. |

## Task slices (build order)

1. **S24.1, `Covers` method names** (criteria 1–3): enums in the index, the lookup module, the symbol table to the editor helpers, the completion and definition providers, the tests above. Needs nothing.
2. **S24.2, `DataProvider` method names** (criteria 4–6): the provider forms on the S24.1 lookup. Needs S24.1.
3. **S24.3, `TestRectorFixtures` paths** (criteria 7–10): the S19 helpers with the new list kind. Needs nothing; can run beside S24.1.
