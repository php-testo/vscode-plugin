import { beforeAll, describe, expect, it } from 'vitest';
import type { WorkspaceIndex } from '../../src/discovery/workspaceIndex';
import { itemsOf, type ItemSpec } from '../../src/discovery/testItems';
import { testId } from '../../src/testo/locationHint';
import { fixtureIndex } from './fixtureIndex';

let baseline: WorkspaceIndex;
let inheritance: WorkspaceIndex;

beforeAll(async () => {
  baseline = await fixtureIndex('test/fixtures/baseline');
  inheritance = await fixtureIndex('test/fixtures/inheritance', '/ws/');
});

/** One line per item: id, label, the file and one-based line it opens, tags, and the copies it runs as. */
function render(items: readonly ItemSpec[], indent = ''): string[] {
  return items.flatMap((item) => {
    const tags = item.tags.map((tag) => ` #${tag}`).join('');
    const runs = item.runsIn === undefined ? '' : ` runs ${item.runsIn.map((copy) => testId(copy)).join(', ')}`;
    return [
      `${indent}${testId(item.location)} "${item.label}" ${item.file} L${String(item.line + 1)}${tags}${runs}`,
      ...render(item.children, `${indent}  `),
    ];
  });
}

function itemsOfFile(index: WorkspaceIndex, path: string): string[] {
  return render(itemsOf(path, index.testsOf(path, () => ({}))));
}

describe('itemsOf: the Test Explorer items of a file (spec S2, criteria 21-23)', () => {
  it('gives an inherited test the id of the concrete class and the file and line that declare it (21, 22)', () => {
    expect(itemsOfFile(baseline, 'tests/Base/ConcreteTest.php')).toEqual([
      'tests/Base/ConcreteTest.php::\\App\\Base\\ConcreteTest "ConcreteTest" tests/Base/ConcreteTest.php L4',
      '  tests/Base/ConcreteTest.php::\\App\\Base\\ConcreteTest::inherited "inherited" tests/Base/AbstractBaseTest.php L7',
    ]);
  });

  it('runs an abstract class and its test as the test of each subclass it is a test in (23)', () => {
    expect(itemsOfFile(baseline, 'tests/Base/AbstractBaseTest.php')).toEqual([
      'tests/Base/AbstractBaseTest.php::\\App\\Base\\AbstractBaseTest "AbstractBaseTest" tests/Base/AbstractBaseTest.php L4' +
        ' runs tests/Base/ConcreteTest.php::\\App\\Base\\ConcreteTest::inherited',
      '  tests/Base/AbstractBaseTest.php::\\App\\Base\\AbstractBaseTest::inherited "inherited" tests/Base/AbstractBaseTest.php L7' +
        ' runs tests/Base/ConcreteTest.php::\\App\\Base\\ConcreteTest::inherited',
    ]);
  });

  it('opens the data sets of an inherited test in the file that declares the test', () => {
    expect(itemsOfFile(inheritance, '/ws/ProvidedChild.php').slice(1)).toEqual([
      '  /ws/ProvidedChild.php::\\Tests\\Fixture\\ProvidedChild::sums "sums" /ws/ProvidedBase.php L14',
      '    /ws/ProvidedChild.php::\\Tests\\Fixture\\ProvidedChild::sums:0:0@test "Dataset #0 [0]" /ws/ProvidedBase.php L13',
      '    /ws/ProvidedChild.php::\\Tests\\Fixture\\ProvidedChild::sums:0:1@test "Dataset #1 [two]" /ws/ProvidedBase.php L13',
    ]);
  });

  it('gives a test its groups as tags', () => {
    expect(itemsOfFile(baseline, 'tests/functions.php')).toEqual([
      'tests/functions.php::\\App\\medianOf "medianOf" tests/functions.php L5',
      'tests/functions.php::\\App\\groupedFunction "groupedFunction" tests/functions.php L9 #fn',
    ]);
  });
});
