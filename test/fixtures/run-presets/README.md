# Run presets: the IDEA plugin's persistence baselines

Copied verbatim from testo-plugin `82d246e` (unchanged since `24f4fb0`, the commit spec S14 cites). Do not edit them.

| File | Source |
|---|---|
| `persistence.txt` | `src/test/testData/baseline/persistence.txt`, written by `PersistenceBaselineTest.testSavedXml` |
| `persistence-legacy.txt` | `src/test/testData/baseline/persistence-legacy.txt`, written by `PersistenceBaselineTest.testLegacyShape` |
| `gradle.run.xml` | `.run/Run Tests.run.xml`, a `.run.xml` file PhpStorm wrote, of another configuration type |

The `<configuration>` sections are JDOM's output (`JDOMUtil.write`): two spaces of indent, `\n` line ends, ` />` on an
empty element.
