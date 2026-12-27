import * as path from 'node:path';
import type { Node, Parser } from 'web-tree-sitter';
import { normalizePath } from '../testo/locationHint';
import { argumentAt, argumentsOf, pathExpression } from './phpValues';
import { isNew, resolveAgainst, resolvePath } from './testoConfig';

/** The list a path entry belongs to: `FinderConfig` include or exclude, or a `SuiteConfig` location list. */
export type PathList = 'include' | 'exclude' | 'location';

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
}

/**
 * The path entries of [source]: each string literal or `__DIR__ . '<literal>'` in the include or exclude list of any
 * `new FinderConfig` and in the location list of any `new SuiteConfig` (spec S19, criteria 5, 8), in source order.
 */
export function configPaths(source: string, parser: Parser, input: { readonly file: string; readonly runDirectory: string }): ConfigPath[] {
  // Most PHP files create neither class: skip their parse.
  const tree = /FinderConfig|SuiteConfig/i.test(source) ? parser.parse(source) : null;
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
  return {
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

/** The entries of [listing] to offer: folders, and files when [completion] takes them, by prefix in any case, sorted. */
export function pathCandidates(completion: PathCompletion, listing: readonly DirectoryEntry[]): DirectoryEntry[] {
  const prefix = completion.prefix.toLowerCase();
  return listing
    .filter((entry) => (entry.directory || completion.files) && entry.name.toLowerCase().startsWith(prefix))
    .sort((a, b) => a.name.localeCompare(b.name, 'en'));
}

/** Testo's words for a path that does not exist (testo `FinderConfig.php:39-48`; spec S19, criterion 7). */
export function missingPathMessage(path: string): string {
  return `File or directory not found: ${path}`;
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
}

/** An existing path is a link to its file or folder (criterion 5); any other is missing (criterion 7). */
export function pathTargets(paths: readonly ConfigPath[], kindOf: (path: string) => 'file' | 'directory' | undefined): PathTargets {
  const links: PathTargets['links'][number][] = [];
  const missing: PathTargets['missing'][number][] = [];
  for (const { start, end, resolved } of paths) {
    const kind = kindOf(resolved);
    if (kind === undefined) {
      missing.push({ start, end, path: resolved });
    } else {
      links.push({ start, end, path: resolved, directory: kind === 'directory' });
    }
  }
  return { links, missing };
}
