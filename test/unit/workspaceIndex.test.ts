import { readdirSync, readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import type { Parser } from 'web-tree-sitter';
import { loadPhpParser } from '../../src/discovery/phpParser';
import { REAL_CLOCK, type SliceClock } from '../../src/discovery/timeSlices';
import { WorkspaceIndex } from '../../src/discovery/workspaceIndex';
import { renderTree } from './foundTree';

const FIXTURE = 'test/fixtures/inheritance';

let parser: Parser;

beforeAll(async () => {
  parser = await loadPhpParser({
    runtimeDirectory: 'node_modules/web-tree-sitter',
    grammar: 'node_modules/tree-sitter-php/tree-sitter-php.wasm',
  });
});

/** An index of every file of `test/fixtures/inheritance/`, keyed by `/ws/<file>`. */
function fixtureIndex(): WorkspaceIndex {
  const index = new WorkspaceIndex(parser);
  for (const file of readdirSync(FIXTURE)) {
    index.set(`/ws/${file}`, readFileSync(`${FIXTURE}/${file}`, 'utf8'));
  }
  return index;
}

function treeOf(index: WorkspaceIndex, file: string): string[] {
  return renderTree(index.testsOf(`/ws/${file}`, () => ({})));
}

describe('WorkspaceIndex: inherited tests (spec S2, criteria 19-21, 25)', () => {
  it('applies a class-level #[Test] of an ancestor at any depth, of a used trait or of a trait it uses (19)', () => {
    // Testo's Reflection::fetchTraits reads the traits of a class and the traits they use, not deeper.
    expect(treeOf(fixtureIndex(), 'ClassLevel.php')).toEqual([
      '\\Tests\\Fixture\\ClassLevelGrandchild L17',
      '  runs L19',
      '\\Tests\\Fixture\\UsesMarkingTrait L27',
      '  alsoRuns L31',
      '\\Tests\\Fixture\\TraitOfTrait L44',
      '  runsToo L48',
    ]);
  });

  it('takes a method whose parent or interface method carries #[Test], and leaves out an overridden hook (20)', () => {
    expect(treeOf(fixtureIndex(), 'Prototypes.php')).toEqual([
      '\\Tests\\Fixture\\ImplementsChecks L16',
      '  check L18',
      '\\Tests\\Fixture\\Overridden L21 abstract',
      '  overridden L24 runs in /ws/Prototypes.php::\\Tests\\Fixture\\Overrides',
      '\\Tests\\Fixture\\Overrides L31',
      '  overridden L33',
      '  works L37',
    ]);
  });

  it("takes a method as a test when its getPrototype() carries #[Test], and no override in between (20)", () => {
    // Spec S2 criterion 20's examples: B::t is a test and C::t is not; a private parent gives no prototype; K::i and
    // D's inherited t take the interface method.
    expect(treeOf(fixtureIndex(), 'PrototypeChain.php')).toEqual([
      '\\Tests\\Fixture\\ProtoMarked L16',
      '  t L19',
      '\\Tests\\Fixture\\ProtoOverride L22',
      '  own L27',
      '\\Tests\\Fixture\\PrivateChild L36',
      '  own L41',
      '\\Tests\\Fixture\\ProtoK L52',
      '  i L54',
      '\\Tests\\Fixture\\ProtoD L63',
      '  t L13',
      // Not TwoIfaces (prototype ProtoPlainJ) nor ExtK (prototype ProtoExtendsI): Testo runs neither.
      '\\Tests\\Fixture\\TwoIfacesRev L89',
      '  m L91',
    ]);
  });

  it('ends on interfaces that extend each other while the code is being typed', () => {
    const index = new WorkspaceIndex(parser);
    index.set(
      '/ws/Cycle.php',
      '<?php interface A extends B { public function m(): void; } interface B extends A {} final class C implements A { #[\\Testo\\Test] public function m(): void {} }',
    );
    expect(renderTree(index.testsOf('/ws/Cycle.php', () => ({})))).toEqual(['\\C L1', '  m L1']);
  });

  it('lists inherited tests under the concrete class with the declaring file and lines (21)', () => {
    // Testo's own fixture: plugin/filter/tests/Unit/Fixture/InheritedName{Base,Child}.php.
    expect(treeOf(fixtureIndex(), 'InheritedNameChild.php')).toEqual([
      '\\Tests\\Fixture\\InheritedNameChild L9',
      '  childName L12',
      '  inheritedName L12 in /ws/InheritedNameBase.php',
      '  alsoInheritedName L15 in /ws/InheritedNameBase.php',
    ]);
  });

  it('adds the groups of the overridden method, the class, its parent and the trait (25)', () => {
    // Testo's InheritedGroupFilterTest: inherited() own, proto, child, base; fromTrait() trait-group, child, base;
    // childOnly() child, base.
    expect(treeOf(fixtureIndex(), 'InheritedGroupTest.php')).toEqual([
      '\\Tests\\Fixture\\InheritedGroupTest L12',
      '  inherited L17 #own #proto #child #base',
      '  childOnly L19 #child #base',
      '  fromTrait L12 #trait-group #child #base in /ws/TaggedTrait.php',
    ]);
  });

  it('takes the data sets of an inherited test from a provider of the concrete class, at the attribute', () => {
    expect(treeOf(fixtureIndex(), 'ProvidedChild.php')).toEqual([
      '\\Tests\\Fixture\\ProvidedChild L7',
      '  sums L14 in /ws/ProvidedBase.php',
      '    :0:0@test "Dataset #0 [0]" L13',
      '    :0:1@test "Dataset #1 [two]" L13',
    ]);
  });

  it('reads providers in other files: a static method of another class and a function (6)', () => {
    expect(treeOf(fixtureIndex(), 'UsesExternalProviders.php')).toEqual([
      '\\Tests\\Fixture\\UsesExternalProviders L10',
      '  compares L15',
      `    :0 "DataProvider([Cases::class, 'pairs'])" L13`,
      '      :0:0@test "Dataset #0 [0]" L13',
      `    :1 "DataProvider('Tests\\Fixture\\moreCases')" L14`,
      '      :1:0@test "Dataset #0 [0]" L14',
      '      :1:1@test "Dataset #1 [1]" L14',
    ]);
  });
});

describe('WorkspaceIndex: abstract classes (spec S2, criterion 23)', () => {
  it('lists the methods that are tests in at least one concrete subclass, with the subclasses they run in', () => {
    expect(treeOf(fixtureIndex(), 'AbstractShared.php')).toEqual([
      '\\Tests\\Fixture\\AbstractShared L9 abstract',
      '  everywhere L12 runs in /ws/SharedOne.php::\\Tests\\Fixture\\SharedOne, /ws/SharedTwo.php::\\Tests\\Fixture\\SharedTwo',
      '  onlyClassLevel L14 runs in /ws/SharedTwo.php::\\Tests\\Fixture\\SharedTwo',
    ]);
  });

  it('tags an abstract test with the tags of its copies and leaves their data sets to the subclasses', () => {
    // CasesFirst overrides the provider, so each subclass runs other data sets than the abstract class declares.
    expect(treeOf(fixtureIndex(), 'AbstractCases.php')).toEqual([
      '\\Tests\\Fixture\\AbstractCases L11 abstract',
      '  checks L21 #first #second runs in /ws/AbstractCases.php::\\Tests\\Fixture\\CasesFirst, /ws/AbstractCases.php::\\Tests\\Fixture\\CasesSecond',
      '\\Tests\\Fixture\\CasesFirst L25',
      '  checks L21 #first',
      '    :0:0@test "Dataset #0 [0]" L29',
      '\\Tests\\Fixture\\CasesSecond L34',
      '  checks L21 #second',
      '    :0:0@test "Dataset #0 [0]" L15',
      '    :0:1@test "Dataset #1 [1]" L16',
    ]);
  });

  it('follows a subclass at any depth and takes the rules of its own file', () => {
    const index = fixtureIndex();
    const outsideForTwo = (path: string) => (path === '/ws/SharedTwo.php' ? undefined : {});
    expect(renderTree(index.testsOf('/ws/AbstractShared.php', outsideForTwo))).toEqual([
      '\\Tests\\Fixture\\AbstractShared L9 abstract',
      '  everywhere L12 runs in /ws/SharedOne.php::\\Tests\\Fixture\\SharedOne',
    ]);
    expect(treeOf(index, 'InheritedNameBase.php')).toEqual([
      '\\Tests\\Fixture\\InheritedNameBase L9 abstract',
      '  inheritedName L12 runs in /ws/InheritedNameChild.php::\\Tests\\Fixture\\InheritedNameChild',
      '  alsoInheritedName L15 runs in /ws/InheritedNameChild.php::\\Tests\\Fixture\\InheritedNameChild',
    ]);
  });
});

describe('WorkspaceIndex: updates', () => {
  const sourceOf = (file: string): string => readFileSync(`${FIXTURE}/${file}`, 'utf8');

  it.each([
    ['ProvidedBase.php', ['/ws/ProvidedChild.php']],
    ['ProvidedChild.php', ['/ws/ProvidedBase.php']],
    ['TaggedTrait.php', ['/ws/InheritedGroupTest.php']],
    ['ExternalProviders.php', ['/ws/UsesExternalProviders.php']],
    ['AbstractShared.php', ['/ws/SharedOne.php', '/ws/SharedTwo.php']],
    ['UsesExternalProviders.php', []],
  ])('gives the dependants of %s to rebuild with it (spec S2, criterion 27)', (file, dependants) => {
    expect(fixtureIndex().update(`/ws/${file}`, sourceOf(file))).toEqual(dependants);
  });

  it('gives the files a changed file depended on before the change too', () => {
    const index = fixtureIndex();
    const detached = sourceOf('SharedOne.php').replace(/extends AbstractShared/, '');
    expect(index.update('/ws/SharedOne.php', detached)).toEqual(['/ws/AbstractShared.php']);
    expect(index.update('/ws/SharedOne.php', detached)).toEqual([]);
  });

  it('lists the files under a folder, not those of a folder whose name starts the same (spec S2, criterion 28)', () => {
    const index = new WorkspaceIndex(parser);
    for (const path of ['d:/ws/tests/Base/A.php', 'd:/ws/tests/Base/Deep/B.php', 'd:/ws/tests/BaseLine/C.php', 'd:/ws/D.php']) {
      index.set(path, '<?php');
    }
    expect(index.pathsUnder('D:\\ws\\tests\\Base')).toEqual(['d:/ws/tests/Base/A.php', 'd:/ws/tests/Base/Deep/B.php']);
  });

  it('finds the dependants of a base class with 2 000 subclasses in well under a second (review of a028f95)', () => {
    // An edit to a project's base TestCase rebuilds its subclasses; finding them ran in O(dependants x files) and took
    // 17.7 s for 2 000 subclasses, on the extension host thread at every keystroke.
    const index = new WorkspaceIndex(parser);
    const base = '<?php abstract class Base { #[\\Testo\\Test] public function a(): void {} }';
    index.set('/ws/Base.php', base);
    const subclasses = Array.from({ length: 2000 }, (_, i) => `/ws/T${String(i).padStart(4, '0')}.php`);
    subclasses.forEach((path, i) => {
      index.set(path, `<?php final class T${String(i)} extends Base {}`);
    });
    const started = performance.now();
    const dependants = index.update('/ws/Base.php', `${base} `);
    const elapsed = performance.now() - started;
    expect(dependants).toEqual(subclasses);
    expect(elapsed).toBeLessThan(1000);
  });

  it('gives the dependants of a deleted file', () => {
    expect(fixtureIndex().delete('/ws/InheritedNameBase.php')).toEqual(['/ws/InheritedNameChild.php']);
  });

  it('forgets a deleted file: its class no longer parents an inherited test', () => {
    const index = fixtureIndex();
    index.delete('/ws/ProvidedBase.php');
    expect(treeOf(index, 'ProvidedChild.php')).toEqual([]);
  });
});

describe('WorkspaceIndex: indexing at start-up (#529)', () => {
  // 3 000 parses take about 1 s alone and several under a loaded machine: vitest's 5 s default cut a full run short (#563).
  it('reads 3 000 files without holding the thread for 500 ms at a time', { timeout: 60_000 }, async () => {
    // One synchronous loop over 3 000 files held the extension host's thread for about 0.8 s, 6 000 for 2.1 s: VS Code
    // reports the host unresponsive after 3 s.
    const source = readFileSync('test/fixtures/workspace/tests/CalculatorTest.php', 'utf8');
    const sources = Array.from({ length: 3000 }, (_, i) => [`/ws/tests/F${String(i)}.php`, source.replace('CalculatorTest', `C${String(i)}`)] as const);
    const index = new WorkspaceIndex(parser);
    // The extension's clock and yield, timing each stretch the index holds the thread between two yields. A timer
    // polling the event loop would also count the time other processes of a loaded machine take the CPU (#563).
    const holds: number[] = [];
    let held = performance.now();
    const clock: SliceClock = {
      now: () => REAL_CLOCK.now(),
      pause: async () => {
        holds.push(performance.now() - held);
        await REAL_CLOCK.pause();
        held = performance.now();
      },
    };
    await index.setAll(sources, clock);
    holds.push(performance.now() - held);
    expect(index.pathsUnder('/ws/tests')).toHaveLength(3000);
    expect(holds.length).toBeGreaterThan(1);
    // The plain loop held it for about 800 ms; a slice is 50 ms and one file.
    expect(Math.max(...holds)).toBeLessThan(500);
  });
});

describe('WorkspaceIndex: edits while the workspace is read (review of a631c29)', () => {
  it('keeps an edit, a save or a delete made between two slices over the earlier read from disk', async () => {
    const test = (name: string): string => `<?php final class ${name} { #[\\Testo\\Test] public function a(): void {} }`;
    const index = new WorkspaceIndex(parser);
    let time = 0;
    let paused = false;
    // Each call to now() passes 100 ms, so every file is a slice of its own; the edits come at the first pause.
    const clock = {
      now: () => (time += 100),
      pause: () => {
        if (!paused) {
          paused = true;
          index.update('/ws/B.php', test('Edited'));
          index.delete('/ws/C.php');
        }
        return Promise.resolve();
      },
    };
    await index.setAll(
      [
        ['/ws/A.php', test('A')],
        ['/ws/B.php', test('OnDisk')],
        ['/ws/C.php', test('C')],
      ],
      clock,
    );
    expect(index.pathsUnder('/ws')).toEqual(['/ws/A.php', '/ws/B.php']);
    expect(renderTree(index.testsOf('/ws/B.php', () => ({})))).toEqual(['\\Edited L1', '  a L1']);
  });
});

describe('WorkspaceIndex: a class declared twice (spec S2, criterion 26)', () => {
  const declares = (name: string, method: string): string =>
    `<?php namespace App; use Testo\\Test; final class ${name} { #[Test] public function ${method}(): void {} }`;

  it('follows the first file in path order and reports each duplicate once', () => {
    const index = new WorkspaceIndex(parser);
    index.set('/ws/b/Twice.php', declares('Twice', 'second'));
    index.set('/ws/a/Twice.php', declares('TWICE', 'first'));
    index.set('/ws/c/Once.php', declares('Once', 'only'));
    expect(index.newDuplicates()).toEqual([{ fqn: '\\App\\TWICE', first: '/ws/a/Twice.php', other: '/ws/b/Twice.php' }]);
    expect(index.newDuplicates()).toEqual([]);
    index.set('/ws/c/Once.php', declares('Once', 'edited'));
    expect(index.newDuplicates()).toEqual([]);
  });

  it('reports a duplicate again after it was gone', () => {
    const index = new WorkspaceIndex(parser);
    index.set('/ws/a/Twice.php', declares('Twice', 'first'));
    index.set('/ws/b/Twice.php', declares('Twice', 'second'));
    index.newDuplicates();
    index.delete('/ws/b/Twice.php');
    expect(index.newDuplicates()).toEqual([]);
    index.set('/ws/b/Twice.php', declares('Twice', 'second'));
    expect(index.newDuplicates()).toHaveLength(1);
  });
});

describe('WorkspaceIndex: a deleted path that holds no indexed file (#530)', () => {
  it('tells a folder that holds an indexed file at any depth from one that holds none', () => {
    const index = new WorkspaceIndex(parser);
    for (const path of ['d:/ws/tests/Base/A.php', 'd:/ws/tests/Base/Deep/B.php', 'd:/ws/D.php']) {
      index.set(path, '<?php');
    }
    expect(index.hasPathsUnder('D:\\ws\\tests')).toBe(true);
    expect(index.hasPathsUnder('d:/ws/tests/Base/Deep/')).toBe(true);
    expect(index.hasPathsUnder('d:/ws/tests/BaseLine')).toBe(false);
    expect(index.hasPathsUnder('d:/ws/vendor')).toBe(false);
    expect(index.hasPathsUnder('d:/ws/D.php')).toBe(false);
  });

  it('forgets a folder once its last indexed file is deleted, and counts a file read twice once', () => {
    const index = new WorkspaceIndex(parser);
    index.set('/ws/src/A.php', '<?php');
    index.set('/ws/src/A.php', '<?php // again');
    index.set('/ws/src/B.php', '<?php');
    index.delete('/ws/src/A.php');
    expect(index.hasPathsUnder('/ws/src')).toBe(true);
    index.delete('/ws/src/B.php');
    expect(index.hasPathsUnder('/ws/src')).toBe(false);
    expect(index.hasPathsUnder('/ws')).toBe(false);
  });

  it('answers 10 000 deletes outside the index of 20 000 files in well under a second', () => {
    // A `composer update` deletes thousands of non-PHP paths; each scanned every indexed path, O(deletes x files).
    const index = new WorkspaceIndex(parser);
    for (let i = 0; i < 20000; i++) {
      index.set(`/ws/tests/F${String(i)}.php`, '<?php');
    }
    const started = performance.now();
    for (let i = 0; i < 10000; i++) {
      expect(index.pathsUnder(`/ws/vendor/package${String(i)}/composer.json`)).toEqual([]);
    }
    expect(performance.now() - started).toBeLessThan(1000);
  });
});

describe('WorkspaceIndex: the names behind the dependants, kept up to date (#542)', () => {
  it('forgets the references of a deleted file', () => {
    const index = new WorkspaceIndex(parser);
    index.set('/ws/Base.php', '<?php abstract class Base {}');
    index.set('/ws/Child.php', '<?php final class Child extends Base {}');
    index.delete('/ws/Child.php');
    expect(index.update('/ws/Base.php', '<?php abstract class Base { }')).toEqual([]);
  });

  it('keeps a class name that a second file still declares after the first one is deleted', () => {
    const index = new WorkspaceIndex(parser);
    index.set('/ws/a/Base.php', '<?php abstract class Base {}');
    index.set('/ws/b/Base.php', '<?php abstract class Base {}');
    index.set('/ws/Child.php', '<?php final class Child extends Base {}');
    index.delete('/ws/a/Base.php');
    expect(index.update('/ws/b/Base.php', '<?php abstract class Base { }')).toEqual(['/ws/Child.php']);
    expect(index.update('/ws/Child.php', '<?php final class Child extends Base { }')).toEqual(['/ws/b/Base.php']);
  });

  it('takes 20 edits of one file in an index of 20 000 files in well under a second', () => {
    // Each edit rebuilt the maps of declared and referenced names from every file, twice: about 94 ms a time at 20 000
    // files, on the extension host thread at every keystroke.
    const index = new WorkspaceIndex(parser);
    for (let i = 0; i < 20000; i++) {
      index.set(`/ws/T${String(i)}.php`, `<?php final class T${String(i)} extends Base${String(i % 50)} {}`);
    }
    const started = performance.now();
    for (let k = 0; k < 20; k++) {
      expect(index.update('/ws/T7.php', `<?php final class T7 extends Base7 {} // ${String(k)}`)).toEqual([]);
    }
    expect(performance.now() - started).toBeLessThan(500);
  });
});

describe('WorkspaceIndex: enums (spec S24, criterion 1)', () => {
  it('reads an enum with its methods and traits into the symbol table, and takes no test from it', () => {
    const index = new WorkspaceIndex(parser);
    index.set(
      '/ws/StatusTest.php',
      [
        '<?php',
        'namespace App;',
        'use Testo\\Test;',
        'enum StatusTest: string implements \\JsonSerializable',
        '{',
        '    use Labels;',
        "    case Open = 'open';",
        '    #[Test]',
        '    public function canClose(): bool { return true; }',
        '    public function jsonSerialize(): mixed { return 1; }',
        '}',
      ].join('\n'),
    );
    const status = index.symbolTable().classOf('\\App\\StatusTest');
    expect(status?.kind).toBe('enum');
    expect(status?.methods.map((method) => [method.name, method.line])).toEqual([['canClose', 8], ['jsonSerialize', 9]]);
    expect(status?.traits).toEqual(['\\App\\Labels']);
    expect(status?.interfaces).toEqual(['\\JsonSerializable']);
    expect(treeOf(index, 'StatusTest.php')).toEqual([]);
  });
});
