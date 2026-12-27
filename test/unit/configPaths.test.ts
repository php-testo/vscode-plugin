import { beforeAll, describe, expect, it } from 'vitest';
import type { Parser } from 'web-tree-sitter';
import {
  configPathAt,
  configPaths,
  missingPathMessage,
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
    });
  });
});

describe('a missing path (spec S19, criterion 7)', () => {
  it('says what Testo says', () => {
    expect(missingPathMessage('C:\\project\\tests\\Gone')).toBe('File or directory not found: C:\\project\\tests\\Gone');
  });
});
