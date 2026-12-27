import * as path from 'node:path';
import type { Node, Parser } from 'web-tree-sitter';
import { normalizePath } from '../testo/locationHint';
import { resolveClassName } from './attributeCaret';
import { argumentAt, argumentsOf, pathExpression } from './phpValues';
import { TestoAttributes } from './testoRules';
import { isNew, resolveAgainst, resolvePath } from './testoConfig';

/**
 * The list a path entry belongs to: `FinderConfig` include or exclude, a `SuiteConfig` location list, or the arguments of
 * `#[TestRectorFixtures]`.
 */
export type PathList = 'include' | 'exclude' | 'location' | 'fixtures';

/** One path entry of a config file (spec S19, criterion 5). */
export interface ConfigPath {
  readonly list: PathList;
  /** The offsets of the string's content, quotes left out. */
  readonly start: number;
  readonly end: number;
  /** The directory a relative path is resolved against: the run directory, or the file's own after `__DIR__ .`. */
  readonly base: string;
  /** Whether the path is written `__DIR__ . '…'`, where a leading slash only joins it to the directory. */
  readonly afterDir: boolean;
  /** The absolute normalised path, resolved as discovery resolves it. */
  readonly resolved: string;
  /** The directory the path must stay inside, when Testo refuses one outside it: the run directory of a fixture path. */
  readonly within?: string;
}

/**
 * The path entries of [source]: each string literal or `__DIR__ . '<literal>'` in the include or exclude list of any
 * `new FinderConfig` and in the location list of any `new SuiteConfig` (spec S19, criteria 5, 8), and each argument of
 * `#[TestRectorFixtures]`, relative to the file's folder (spec S24, criteria 7–10), in source order.
 */
export function configPaths(source: string, parser: Parser, input: { readonly file: string; readonly runDirectory: string }): ConfigPath[] {
  // Most PHP files create neither class: skip their parse.
  const tree = /FinderConfig|SuiteConfig|TestRectorFixtures/i.test(source) ? parser.parse(source) : null;
  if (tree === null) {
    return [];
  }
  try {
    const dir = path.posix.dirname(normalizePath(input.file));
    const runDirectory = normalizePath(input.runDirectory);
    const found: ConfigPath[] = [];
    for (const created of tree.rootNode.descendantsOfType('object_creation_expression')) {
      for (const [list, node] of pathLists(created)) {
        found.push(...entriesOf(node, list, runDirectory, dir));
      }
    }
    for (const attribute of tree.rootNode.descendantsOfType('attribute')) {
      found.push(...fixturePaths(attribute, tree.rootNode, runDirectory, dir));
    }
    return found.sort((a, b) => a.start - b.start);
  } finally {
    tree.delete();
  }
}

/** The entry whose content holds [offset], its ends included. */
export function configPathAt(paths: readonly ConfigPath[], offset: number): ConfigPath | undefined {
  return paths.find((entry) => offset >= entry.start && offset <= entry.end);
}

/** What to offer at a caret inside an entry (spec S19, criterion 6). */
export interface PathCompletion {
  /** The absolute normalised directory to list. */
  readonly directory: string;
  /** The part of the segment typed before the caret. */
  readonly prefix: string;
  /** Whether files are offered too: not in an exclude list. */
  readonly files: boolean;
  /** The ending an offered file has, when not every file is: `.php.inc` for a fixture path. */
  readonly fileSuffix?: string;
  /** The offsets of the segment a picked name replaces. */
  readonly replace: { readonly start: number; readonly end: number };
}

/** The directory of the text typed before [offset] in [entry] of [source], and the segment being typed. */
export function pathCompletion(entry: ConfigPath, source: string, offset: number): PathCompletion {
  const content = source.slice(entry.start, entry.end);
  const typed = content.slice(0, offset - entry.start);
  const segmentStart = Math.max(typed.lastIndexOf('/'), typed.lastIndexOf('\\')) + 1;
  const rest = content.slice(typed.length).search(/[\\/]/);
  const folder = typed.slice(0, segmentStart);
  const fixture = entry.list === 'fixtures' ? { fileSuffix: FIXTURE_SUFFIX } : {};
  return {
    ...fixture,
    directory: resolveAgainst(entry.base, entry.afterDir ? folder.replace(/^[\\/]/, '') : folder).replace(/(.)\/$/, '$1'),
    prefix: typed.slice(segmentStart),
    files: entry.list !== 'exclude',
    replace: { start: entry.start + segmentStart, end: rest < 0 ? entry.end : offset + rest },
  };
}

/** One entry of a directory listing. */
export interface DirectoryEntry {
  readonly name: string;
  readonly directory: boolean;
}

/**
 * The entries of [listing] to offer: folders, and files when [completion] takes them, with its file ending if it names
 * one, by prefix in any case, sorted.
 */
export function pathCandidates(completion: PathCompletion, listing: readonly DirectoryEntry[]): DirectoryEntry[] {
  const prefix = completion.prefix.toLowerCase();
  const suffix = completion.fileSuffix?.toLowerCase() ?? '';
  const offered = (entry: DirectoryEntry): boolean => entry.directory || (completion.files && entry.name.toLowerCase().endsWith(suffix));
  return listing
    .filter((entry) => offered(entry) && entry.name.toLowerCase().startsWith(prefix))
    .sort((a, b) => a.name.localeCompare(b.name, 'en'));
}

/** Testo's words for a path that does not exist (testo `FinderConfig.php:39-48`; spec S19, criterion 7). */
export function missingPathMessage(path: string): string {
  return `File or directory not found: ${path}`;
}

/** Testo's words for a path outside the directory it must stay in (internal/path `Path.php:261-267`; spec S24, criterion 10). */
export function outsidePathMessage(path: string, directory: string): string {
  return `Cannot resolve absolute path \`${path}\` against \`${directory}\`: path does not start with the given directory.`;
}

/** A folder yields only the fixtures of this ending (testo `FixtureResolver.php:21`; spec S24, Q3). */
const FIXTURE_SUFFIX = '.php.inc';

/**
 * The arguments of [attribute] when it is `#[TestRectorFixtures]`: each relative to [dir], the folder of the rule's
 * file, and bound to stay inside [runDirectory] (testo `FixtureResolver.php:43-66`).
 */
function fixturePaths(attribute: Node, root: Node, runDirectory: string, dir: string): ConfigPath[] {
  const name = attribute.namedChildren.find((child) => child.type === 'name' || child.type === 'qualified_name');
  if (name === undefined || resolveClassName(name.text, root, attribute.startIndex).toLowerCase() !== TestoAttributes.rectorTestFixtures.toLowerCase()) {
    return [];
  }
  return argumentsOf(attribute).flatMap(({ value }) => {
    const found = pathExpression(value);
    return found === undefined
      ? []
      : [{
        list: 'fixtures',
        start: found.literal.startIndex + 1,
        end: found.literal.endIndex - 1,
        base: dir,
        afterDir: found.afterDir,
        resolved: resolvePath(found, dir, dir),
        within: runDirectory,
      }];
  });
}

/** The path lists of a `new`: include and exclude of `FinderConfig`, a literal location list of `SuiteConfig`. */
function pathLists(created: Node): [PathList, Node][] {
  const args = argumentsOf(created);
  if (isNew(created, 'FinderConfig')) {
    const lists: [PathList, Node | undefined][] = [['include', argumentAt(args, 0, 'include')], ['exclude', argumentAt(args, 1, 'exclude')]];
    return lists.flatMap(([list, node]) => (node === undefined ? [] : [[list, node]]));
  }
  const location = isNew(created, 'SuiteConfig') ? argumentAt(args, 1, 'location') : undefined;
  return location === undefined ? [] : [['location', location]];
}

function entriesOf(list: Node, kind: PathList, runDirectory: string, dir: string): ConfigPath[] {
  if (list.type !== 'array_creation_expression') {
    return [];
  }
  return list.namedChildren
    .filter((element) => element.type === 'array_element_initializer' && element.namedChildren.length === 1)
    .flatMap((element) => {
      const found = pathExpression(element.namedChildren[0]);
      if (found === undefined) {
        return [];
      }
      return [{
        list: kind,
        start: found.literal.startIndex + 1,
        end: found.literal.endIndex - 1,
        base: found.afterDir ? dir : runDirectory,
        afterDir: found.afterDir,
        resolved: resolvePath(found, runDirectory, dir),
      }];
    });
}

/** The links to make and the warnings to show for [paths], by what [kindOf] says lies at each resolved path. */
export interface PathTargets {
  readonly links: readonly { readonly start: number; readonly end: number; readonly path: string; readonly directory: boolean }[];
  readonly missing: readonly { readonly start: number; readonly end: number; readonly path: string }[];
  /** The paths outside the directory they must stay in, with that directory: no link, whether they exist or not. */
  readonly outside: readonly { readonly start: number; readonly end: number; readonly path: string; readonly within: string }[];
}

/**
 * A path outside the directory it must stay in is outside (spec S24, criterion 10); else an existing path is a link to
 * its file or folder (spec S19, criterion 5), and any other is missing (criterion 7).
 */
export function pathTargets(paths: readonly ConfigPath[], kindOf: (path: string) => 'file' | 'directory' | undefined): PathTargets {
  const links: PathTargets['links'][number][] = [];
  const missing: PathTargets['missing'][number][] = [];
  const outside: PathTargets['outside'][number][] = [];
  for (const { start, end, resolved, within } of paths) {
    if (within !== undefined && !isInside(resolved, within)) {
      outside.push({ start, end, path: resolved, within });
      continue;
    }
    const kind = kindOf(resolved);
    if (kind === undefined) {
      missing.push({ start, end, path: resolved });
    } else {
      links.push({ start, end, path: resolved, directory: kind === 'directory' });
    }
  }
  return { links, missing, outside };
}

/** Whether [path] is [directory] or lies under it, as Testo compares them: by normalised text. */
function isInside(path: string, directory: string): boolean {
  const root = directory.replace(/\/$/, '');
  return path === root || path.startsWith(`${root}/`);
}
