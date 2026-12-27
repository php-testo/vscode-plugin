import { beforeAll, describe, expect, it } from 'vitest';
import type { Parser } from 'web-tree-sitter';
import {
  configPathAt,
  configPaths,
  missingPathMessage,
  outsidePathMessage,
  pathCandidates,
  pathCompletion,
  pathTargets,
  type ConfigPath,
} from '../../src/discovery/configPaths';
import { loadPhpParser } from '../../src/discovery/phpParser';

// Spec S19 criteria 5–8: the entries of `new FinderConfig` include/exclude and of a `new SuiteConfig` location list,
// resolved as discovery resolves them (a literal against the run directory, `__DIR__ . '…'` against the file's
// directory), the folders and files to offer inside one, and Testo's message for a missing path
// (`T:core/Application/Config/FinderConfig.php:39-48`: «File or directory not found: $path»).

let parser: Parser;

beforeAll(async () => {
  parser = await loadPhpParser({
    runtimeDirectory: 'node_modules/web-tree-sitter',
    grammar: 'node_modules/tree-sitter-php/tree-sitter-php.wasm',
  });
});

const RUN = '/project';
const FILE = '/project/config/testo.php';

function entries(source: string): ConfigPath[] {
  return configPaths(source, parser, { file: FILE, runDirectory: RUN });
}

/** The offsets of the [nth] occurrence of [content] in [source]. */
function span(source: string, content: string, nth = 0): { readonly start: number; readonly end: number } {
  let start = source.indexOf(content);
  for (let index = 0; index < nth; index++) {
    start = source.indexOf(content, start + 1);
  }
  return { start, end: start + content.length };
}

describe('the path entries of a config file (spec S19, criteria 5, 8)', () => {
  it('reads positional include and exclude of new FinderConfig, a literal against the run directory', () => {
    const source = "<?php\nreturn new FinderConfig(['tests', 'src/Unit'], ['tests/Fixtures']);\n";
    expect(entries(source)).toEqual([
      { list: 'include', ...span(source, 'tests'), base: '/project', afterDir: false, resolved: '/project/tests' },
      { list: 'include', ...span(source, 'src/Unit'), base: '/project', afterDir: false, resolved: '/project/src/Unit' },
      { list: 'exclude', ...span(source, 'tests/Fixtures'), base: '/project', afterDir: false, resolved: '/project/tests/Fixtures' },
    ]);
  });

  it('reads named arguments, also the include keyword, and __DIR__ . a literal against the file\'s directory', () => {
    const source = "<?php\n$f = new \\Testo\\Application\\Config\\FinderConfig(exclude: [__DIR__ . '/../vendor'], include: [__DIR__ . '/tests']);\n";
    expect(entries(source)).toEqual([
      { list: 'exclude', ...span(source, '/../vendor'), base: '/project/config', afterDir: true, resolved: '/project/vendor' },
      { list: 'include', ...span(source, '/tests'), base: '/project/config', afterDir: true, resolved: '/project/config/tests' },
    ]);
  });

  it('reads the location list of new SuiteConfig, positional or named, and a FinderConfig given as its location', () => {
    const source = [
      '<?php',
      'return [',
      "    new SuiteConfig('Unit', ['tests/Unit']),",
      "    new SuiteConfig(name: 'Feature', location: [\"tests/Feature\"]),",
      "    new SuiteConfig('Mixed', new FinderConfig(include: ['tests/Mixed'])),",
      '];',
      '',
    ].join('\n');
    expect(entries(source).map((entry) => [entry.list, entry.resolved])).toEqual([
      ['location', '/project/tests/Unit'],
      ['location', '/project/tests/Feature'],
      ['include', '/project/tests/Mixed'],
    ]);
  });

  it('takes an absolute literal as it is', () => {
    expect(entries("<?php\nnew FinderConfig(['/opt/shared/tests']);\n").map((entry) => entry.resolved)).toEqual(['/opt/shared/tests']);
  });

  it('gives nothing for an entry that is not a literal or __DIR__ . a literal (criterion 8)', () => {
    const source = [
      '<?php',
      "new FinderConfig([$root, __DIR__ . '/a' . '/b', \"tests/{$suite}\", dirname(__DIR__) . '/c', 'k' => 'keyed', ...$more]);",
      "new SuiteConfig('X', $locations);",
      "new SuiteConfig('Y', ['tests/Y'], 'not a location');",
      "new Other(['tests']);",
      '',
    ].join('\n');
    expect(entries(source).map((entry) => entry.resolved)).toEqual(['/project/tests/Y']);
  });

  it('finds the entry whose content holds an offset, the quotes left out', () => {
    const source = "<?php\nnew FinderConfig(['tests', 'src']);\n";
    const paths = entries(source);
    const { start, end } = span(source, 'src');
    expect(configPathAt(paths, start)?.resolved).toBe('/project/src');
    expect(configPathAt(paths, end)?.resolved).toBe('/project/src');
    expect(configPathAt(paths, start - 1)).toBeUndefined();
  });
});

describe('the folders and files to offer inside an entry (spec S19, criterion 6)', () => {
  function completionAt(source: string): ReturnType<typeof pathCompletion> | undefined {
    const offset = source.indexOf('<caret>');
    const plain = source.replace('<caret>', '');
    const paths = entries(plain);
    const entry = configPathAt(paths, offset);
    return entry === undefined ? undefined : pathCompletion(entry, plain, offset);
  }

  it('lists the directory of the typed prefix and replaces the segment being typed', () => {
    const source = "<?php\nnew FinderConfig(['tests/Un<caret>it/More']);\n";
    const plain = source.replace('<caret>', '');
    expect(completionAt(source)).toEqual({
      directory: '/project/tests',
      prefix: 'Un',
      files: true,
      replace: { start: plain.indexOf('Unit'), end: plain.indexOf('Unit') + 'Unit'.length },
    });
  });

  it('lists the run directory for an empty string, and the file\'s directory after __DIR__ ., leading slash dropped', () => {
    expect(completionAt("<?php\nnew FinderConfig(['<caret>']);\n")).toMatchObject({ directory: '/project', prefix: '' });
    expect(completionAt("<?php\nnew FinderConfig([__DIR__ . '/<caret>']);\n")).toMatchObject({ directory: '/project/config', prefix: '' });
    expect(completionAt("<?php\nnew FinderConfig([__DIR__ . '/../sr<caret>']);\n")).toMatchObject({ directory: '/project', prefix: 'sr' });
  });

  it('offers no files in exclude', () => {
    expect(completionAt("<?php\nnew FinderConfig([], ['te<caret>']);\n")).toMatchObject({ files: false });
    expect(completionAt("<?php\nnew SuiteConfig('U', ['te<caret>']);\n")).toMatchObject({ files: true });
  });

  it('keeps the folders and, when asked, the files whose name starts with the prefix, any case, sorted', () => {
    const listing = [
      { name: 'Unit', directory: true },
      { name: 'unit.php', directory: false },
      { name: 'Feature', directory: true },
      { name: 'Ugly', directory: true },
      { name: 'README.md', directory: false },
    ];
    expect(pathCandidates({ directory: '/x', prefix: 'u', files: true, replace: { start: 0, end: 0 } }, listing)).toEqual([
      { name: 'Ugly', directory: true },
      { name: 'Unit', directory: true },
      { name: 'unit.php', directory: false },
    ]);
    expect(pathCandidates({ directory: '/x', prefix: '', files: false, replace: { start: 0, end: 0 } }, listing).map((each) => each.name)).toEqual(['Feature', 'Ugly', 'Unit']);
  });
});

describe('links and warnings (spec S19, criteria 5, 7)', () => {
  it('links a file and a folder that exist, and names each path that does not', () => {
    const source = "<?php\nnew FinderConfig(['tests', 'run.php', 'gone']);\n";
    const kinds: Readonly<Record<string, 'file' | 'directory'>> = { '/project/tests': 'directory', '/project/run.php': 'file' };
    expect(pathTargets(entries(source), (each) => kinds[each])).toEqual({
      links: [
        { ...span(source, 'tests'), path: '/project/tests', directory: true },
        { ...span(source, 'run.php'), path: '/project/run.php', directory: false },
      ],
      missing: [{ ...span(source, 'gone'), path: '/project/gone' }],
      outside: [],
    });
  });
});

// Spec S24 criteria 7–10: each string of `#[TestRectorFixtures(…)]` is a path relative to the folder of the rule's
// file, or absolute, that must stay inside the run directory (`T:bridge/rector/src/Testing/TestRectorFixtures.php:14-17`,
// `T:bridge/rector/src/Testing/Internal/FixtureResolver.php:43-66`); a folder yields its `*.php.inc` files. Testo's
// words for a path outside: `P:src/Path.php:261-267`.
describe('the fixture paths of #[TestRectorFixtures] (spec S24, criteria 7–10)', () => {
  const RULE = '/project/src/Rule/MyRule.php';

  function fixtures(source: string): ConfigPath[] {
    return configPaths(source, parser, { file: RULE, runDirectory: RUN });
  }

  /** The offsets of the content of the string literal `'[content]'` in [source]: the attribute's name holds «Fixture» too. */
  function quoted(source: string, content: string): { readonly start: number; readonly end: number } {
    const start = source.indexOf(`'${content}'`) + 1;
    return { start, end: start + content.length };
  }

  it('reads every string argument against the folder of the file, __DIR__ . a literal and an absolute path too', () => {
    const source = [
      '<?php',
      'namespace App\\Rule;',
      'use Testo\\Bridge\\Rector\\Testing\\TestRectorFixtures;',
      "#[TestRectorFixtures('Fixture', 'more/one.php.inc', __DIR__ . '/Other', '/project/tests/Abs', '../../../elsewhere')]",
      'final class MyRule {}',
      '',
    ].join('\n');
    const entry = (content: string, resolved: string, afterDir = false): ConfigPath => ({
      list: 'fixtures', ...quoted(source, content), base: '/project/src/Rule', afterDir, resolved, within: '/project',
    });
    expect(fixtures(source)).toEqual([
      entry('Fixture', '/project/src/Rule/Fixture'),
      entry('more/one.php.inc', '/project/src/Rule/more/one.php.inc'),
      entry('/Other', '/project/src/Rule/Other', true),
      entry('/project/tests/Abs', '/project/tests/Abs'),
      entry('../../../elsewhere', '/elsewhere'),
    ]);
  });

  it('knows the attribute fully qualified or under an alias, and no other class of that short name', () => {
    const source = [
      '<?php',
      'namespace App\\Rule;',
      'use Testo\\Bridge\\Rector\\Testing\\TestRectorFixtures as Fixtures;',
      "#[\\Testo\\Bridge\\Rector\\Testing\\TestRectorFixtures('A')]",
      "#[Fixtures('B')]",
      'final class One {}',
      "#[\\App\\TestRectorFixtures('C'), Other('D')]",
      'final class Two {}',
      "new \\Testo\\Bridge\\Rector\\Testing\\TestRectorFixtures('E');",
      '',
    ].join('\n');
    expect(fixtures(source).map((entry) => entry.resolved)).toEqual(['/project/src/Rule/A', '/project/src/Rule/B']);
  });

  it('offers folders and *.php.inc files only, from the folder of the file or an absolute folder', () => {
    function completionAt(source: string): ReturnType<typeof pathCompletion> | undefined {
      const offset = source.indexOf('<caret>');
      const plain = source.replace('<caret>', '');
      const entry = configPathAt(fixtures(plain), offset);
      return entry === undefined ? undefined : pathCompletion(entry, plain, offset);
    }
    const attribute = (argument: string): string => `<?php\n#[\\Testo\\Bridge\\Rector\\Testing\\TestRectorFixtures(${argument})]\nclass R {}\n`;
    expect(completionAt(attribute("'<caret>'"))).toMatchObject({ directory: '/project/src/Rule', prefix: '', files: true, fileSuffix: '.php.inc' });
    expect(completionAt(attribute("'Fixture/ca<caret>'"))).toMatchObject({ directory: '/project/src/Rule/Fixture', prefix: 'ca' });
    expect(completionAt(attribute("'/project/te<caret>'"))).toMatchObject({ directory: '/project', prefix: 'te' });

    const listing = [
      { name: 'Fixture', directory: true },
      { name: 'case.php.inc', directory: false },
      { name: 'MyRule.php', directory: false },
      { name: 'notes.txt', directory: false },
    ];
    const completion = { directory: '/x', prefix: '', files: true, fileSuffix: '.php.inc', replace: { start: 0, end: 0 } };
    expect(pathCandidates(completion, listing).map((each) => each.name)).toEqual(['case.php.inc', 'Fixture']);
  });

  it('links a path inside the run directory that exists, names one that does not, and one outside, existing or not', () => {
    const source = "<?php\n#[\\Testo\\Bridge\\Rector\\Testing\\TestRectorFixtures('Fixture', 'gone', '../../..', '/tmp/rules', '../../../project-old')]\nclass R {}\n";
    const kinds: Readonly<Record<string, 'file' | 'directory'>> = { '/project/src/Rule/Fixture': 'directory', '/tmp/rules': 'directory' };
    expect(pathTargets(fixtures(source), (each) => kinds[each])).toEqual({
      links: [{ ...quoted(source, 'Fixture'), path: '/project/src/Rule/Fixture', directory: true }],
      missing: [{ ...quoted(source, 'gone'), path: '/project/src/Rule/gone' }],
      outside: [
        { ...quoted(source, '../../..'), path: '/', within: '/project' },
        { ...quoted(source, '/tmp/rules'), path: '/tmp/rules', within: '/project' },
        { ...quoted(source, '../../../project-old'), path: '/project-old', within: '/project' },
      ],
    });
  });

  it('takes the run directory itself as inside', () => {
    const source = "<?php\n#[\\Testo\\Bridge\\Rector\\Testing\\TestRectorFixtures('../..')]\nclass R {}\n";
    expect(pathTargets(fixtures(source), () => 'directory')).toMatchObject({ links: [{ path: '/project' }], outside: [] });
  });

  it('says what Testo says for a path outside', () => {
    expect(outsidePathMessage('C:\\elsewhere', 'C:\\project')).toBe(
      'Cannot resolve absolute path `C:\\elsewhere` against `C:\\project`: path does not start with the given directory.',
    );
  });
});

describe('a missing path (spec S19, criterion 7)', () => {
  it('says what Testo says', () => {
    expect(missingPathMessage('C:\\project\\tests\\Gone')).toBe('File or directory not found: C:\\project\\tests\\Gone');
  });
});
