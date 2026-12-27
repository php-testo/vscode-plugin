import * as path from 'node:path';
import type { Node, Parser, Tree } from 'web-tree-sitter';
import { normalizePath } from '../testo/locationHint';
import { argumentAt, argumentsOf, pathExpression, stringLiteral, type PathExpression } from './phpValues';
import type { DiscoveryRules, NamingConvention } from './testoRules';

/** One suite as the extension reads it: absolute normalised paths it scans and leaves out, and its plugins' rules. */
export interface SuiteScope {
  readonly include: readonly string[];
  readonly exclude: readonly string[];
  readonly rules: DiscoveryRules;
}

/** What the Testo config file says about where tests are and how they are found. */
export interface TestoSuites {
  /** The suites; undefined when the config is built in code and the whole workspace is scanned (spec S2, Q5). */
  readonly suites?: readonly SuiteScope[];
  /** The rules of a file when the whole workspace is scanned: the root config's own plugins. */
  readonly workspaceRules: DiscoveryRules;
  /** The config file and the files it requires that were read, for knowing when to read again. */
  readonly files: readonly string[];
  /** The literal names of its `new SuiteConfig`, in config order, each once, also when its locations cannot be read (spec S20, criterion 6). */
  readonly suiteNames: readonly string[];
}

export interface ConfigInput {
  readonly runDirectory: string;
  /** The config file, absolute; undefined when there is none. */
  readonly configFile: string | undefined;
  /** A file's text, undefined when it cannot be read. */
  readonly readFile: (path: string) => string | undefined;
  readonly parser: Parser;
}

const DEFAULT_CONVENTION: NamingConvention = { caseSuffix: 'Test', testPrefix: 'test', allowPrivate: false };

/**
 * The config file Testo reads: the configured one, relative paths against the run directory, else `testo.php` of the
 * run directory when it exists (testo `Command/Base.php:109-125`).
 */
export function configFileOf(input: {
  readonly runDirectory: string;
  readonly config?: string;
  readonly exists: (path: string) => boolean;
}): string | undefined {
  const candidate = configCandidateOf(input);
  return input.config !== undefined || input.exists(candidate) ? candidate : undefined;
}

/** The file {@link configFileOf} takes when it exists: the configured one, else `testo.php` of the run directory. */
export function configCandidateOf(input: { readonly runDirectory: string; readonly config?: string | undefined }): string {
  return input.config !== undefined
    ? resolveAgainst(input.runDirectory, input.config)
    : `${normalizePath(input.runDirectory).replace(/\/$/, '')}/testo.php`;
}

/**
 * Whether a change of [file] may change what a config says: it is one of the [candidates] of {@link configCandidateOf},
 * or one of the files a reading [read]. Any other `testo.php`, such as a copy a tool writes, is not (#591).
 */
export function isConfigPath(file: string, candidates: readonly string[], read: readonly string[]): boolean {
  const path = normalizePath(file);
  return candidates.includes(path) || read.includes(path);
}

/**
 * The rules a file is read with, or undefined when it lies outside every suite location and Testo never scans it. When
 * the whole workspace is taken, a file [hidden] says is hidden (by `files.exclude`) is left out as well (#591).
 */
export function rulesForFile(file: string, config: TestoSuites, hidden: (file: string) => boolean = () => false): DiscoveryRules | undefined {
  if (config.suites === undefined) {
    return hidden(file) ? undefined : config.workspaceRules;
  }
  const target = normalizePath(file);
  const matching = config.suites.filter(
    (suite) => suite.include.some((root) => isUnder(target, root)) && !suite.exclude.some((root) => isUnder(target, root)),
  );
  if (matching.length === 0) {
    return undefined;
  }
  const convention = matching.find((suite) => suite.rules.convention !== undefined)?.rules.convention;
  return {
    ...(convention === undefined ? {} : { convention }),
    ...(matching.some((suite) => suite.rules.rectorFixtures === true) ? { rectorFixtures: true } : {}),
  };
}

/** Reads the suites of the config file statically (spec S2, assumptions 5 and 6). */
export function readTestoConfig(input: ConfigInput): TestoSuites {
  const reader = new ConfigReader(input);
  try {
    return reader.read();
  } finally {
    reader.dispose();
  }
}

class ConfigReader {
  private readonly files: string[] = [];
  /** The parsed files, alive while their nodes are read. */
  private readonly trees: Tree[] = [];

  constructor(private readonly input: ConfigInput) {}

  read(): TestoSuites {
    const { configFile, runDirectory } = this.input;
    const defaultSuites = [{ include: [resolveAgainst(runDirectory, 'tests')], exclude: [], rules: {} }];
    if (configFile === undefined) {
      return { suites: defaultSuites, workspaceRules: {}, files: [], suiteNames: [] };
    }
    const root = this.returned(configFile, (value) => (isNew(value, 'ApplicationConfig') ? value : undefined));
    if (root === undefined) {
      return { workspaceRules: {}, files: this.files, suiteNames: [] };
    }
    const args = argumentsOf(root);
    const rootRules = pluginRules(argumentAt(args, 2, 'plugins'));
    const suitesNode = argumentAt(args, 1, 'suites');
    if (suitesNode === undefined) {
      return { suites: defaultSuites.map((suite) => ({ ...suite, rules: rootRules })), workspaceRules: rootRules, files: this.files, suiteNames: [] };
    }
    const listed = this.suiteList(suitesNode, dirOf(configFile), true);
    const suiteNames = [...new Set((listed ?? []).map(({ node }) => stringLiteral(argumentAt(argumentsOf(node), 0, 'name'))).filter((name) => name !== undefined))];
    const suites = listed?.map((suite) => this.suite(suite));
    if (suites === undefined || suites.some((suite) => suite === undefined)) {
      return { workspaceRules: rootRules, files: this.files, suiteNames };
    }
    return {
      suites: suites.filter((suite) => suite !== undefined).map((suite) => ({ ...suite, rules: merge(suite.rules, rootRules) })),
      workspaceRules: rootRules,
      files: this.files,
      suiteNames,
    };
  }

  dispose(): void {
    for (const tree of this.trees) {
      tree.delete();
    }
  }

  /** The `new SuiteConfig(...)` nodes a `suites` value lists, each with the directory `__DIR__` means in it. */
  private suiteList(node: Node, dir: string, mayRequire: boolean): InFile[] | undefined {
    if (node.type === 'array_creation_expression') {
      const items: InFile[] = [];
      for (const element of node.namedChildren.filter((child) => child.type === 'array_element_initializer')) {
        const value = element.namedChildren[0];
        const spread = value?.type === 'variadic_unpacking' ? value.namedChildren[0] : undefined;
        const listed = spread === undefined ? listedSuite(value, dir) : mayRequire ? this.suiteList(spread, dir, false) : undefined;
        if (listed === undefined) {
          return undefined;
        }
        items.push(...listed);
      }
      return items;
    }
    if (!mayRequire) {
      return undefined;
    }
    if (isRequire(node)) {
      const file = this.requiredFile(node, dir);
      const list = file === undefined ? undefined : this.returned(file, (value) => (value.type === 'array_creation_expression' ? value : undefined));
      return list === undefined || file === undefined ? undefined : this.suiteList(list, dirOf(file), false);
    }
    // `(require 'module/testo.php')->suites`: the module's suites, without its plugins.
    const object = unparenthesized(node.childForFieldName('object'));
    if (node.type === 'member_access_expression' && node.childForFieldName('name')?.text === 'suites' && object !== undefined && isRequire(object)) {
      const file = this.requiredFile(object, dir);
      const module = file === undefined ? undefined : this.returned(file, (value) => (isNew(value, 'ApplicationConfig') ? value : undefined));
      const suites = module === undefined ? undefined : argumentAt(argumentsOf(module), 1, 'suites');
      return suites === undefined || file === undefined ? undefined : this.suiteList(suites, dirOf(file), false);
    }
    return undefined;
  }

  private suite({ node, dir }: InFile): SuiteScope | undefined {
    const args = argumentsOf(node);
    const location = argumentAt(args, 1, 'location');
    const rules = pluginRules(argumentAt(args, 2, 'plugins'));
    if (location?.type === 'array_creation_expression') {
      const include = this.paths(location, dir);
      return include === undefined ? undefined : { include, exclude: [], rules };
    }
    if (location !== undefined && isNew(location, 'FinderConfig')) {
      const finderArgs = argumentsOf(location);
      const includeNode = argumentAt(finderArgs, 0, 'include');
      const excludeNode = argumentAt(finderArgs, 1, 'exclude');
      const include = includeNode === undefined ? [] : this.paths(includeNode, dir);
      const exclude = excludeNode === undefined ? [] : this.paths(excludeNode, dir);
      return include === undefined || exclude === undefined ? undefined : { include, exclude, rules };
    }
    return undefined;
  }

  /** The paths of a literal list: string literals against the run directory, `__DIR__ . '…'` against [dir]. */
  private paths(list: Node, dir: string): string[] | undefined {
    if (list.type !== 'array_creation_expression') {
      return undefined;
    }
    const paths = list.namedChildren
      .filter((child) => child.type === 'array_element_initializer')
      .map((element) => (element.namedChildren.length === 1 ? this.pathOf(element.namedChildren[0], dir) : undefined));
    return paths.every((value) => value !== undefined) ? paths : undefined;
  }

  private pathOf(node: Node | undefined, dir: string): string | undefined {
    const path = pathExpression(node);
    return path === undefined ? undefined : resolvePath(path, this.input.runDirectory, dir);
  }

  private requiredFile(node: Node, dir: string): string | undefined {
    return this.pathOf(node.namedChildren[0], dir);
  }

  /** The value of a file's top-level `return` that [accept] takes; each file read is kept in {@link files}. */
  private returned(file: string, accept: (value: Node) => Node | undefined): Node | undefined {
    const source = this.input.readFile(file);
    if (source === undefined) {
      return undefined;
    }
    this.files.push(file);
    const tree = this.input.parser.parse(source);
    if (tree !== null) {
      this.trees.push(tree);
    }
    const value = tree?.rootNode.namedChildren.find((child) => child.type === 'return_statement')?.namedChildren[0];
    return value === undefined ? undefined : accept(value);
  }
}

interface InFile {
  readonly node: Node;
  /** What `__DIR__` means where [node] is written. */
  readonly dir: string;
}

function listedSuite(value: Node | undefined, dir: string): InFile[] | undefined {
  return value !== undefined && isNew(value, 'SuiteConfig') ? [{ node: value, dir }] : undefined;
}

/** The rules of the plugins `new NamingConventionPlugin(…)` and `new RectorTestingPlugin(…)` found in [plugins]. */
function pluginRules(plugins: Node | undefined): DiscoveryRules {
  const created = plugins === undefined ? [] : [plugins, ...plugins.descendantsOfType('object_creation_expression')];
  const convention = created.find((node) => isNew(node, 'NamingConventionPlugin'));
  const rector = created.some((node) => isNew(node, 'RectorTestingPlugin'));
  return {
    ...(convention === undefined ? {} : { convention: conventionOf(convention) }),
    ...(rector ? { rectorFixtures: true } : {}),
  };
}

/** The plugin's options where they are literals, else their defaults (testo `NamingConventionPlugin.php:56-72`). */
function conventionOf(node: Node): NamingConvention {
  const args = argumentsOf(node);
  const allowPrivate = argumentAt(args, 2, 'allowPrivate')?.text.toLowerCase();
  return {
    caseSuffix: stringLiteral(argumentAt(args, 0, 'caseSuffix')) ?? DEFAULT_CONVENTION.caseSuffix,
    testPrefix: stringLiteral(argumentAt(args, 1, 'testPrefix')) ?? DEFAULT_CONVENTION.testPrefix,
    allowPrivate: allowPrivate === 'true' ? true : allowPrivate === 'false' ? false : DEFAULT_CONVENTION.allowPrivate,
  };
}

/** A suite's own plugins first, then the root config's. */
function merge(suite: DiscoveryRules, root: DiscoveryRules): DiscoveryRules {
  const convention = suite.convention ?? root.convention;
  return {
    ...(convention === undefined ? {} : { convention }),
    ...(suite.rectorFixtures === true || root.rectorFixtures === true ? { rectorFixtures: true } : {}),
  };
}

/** Whether [node] is `new <any namespace>\<className>(…)`. */
export function isNew(node: Node, className: string): boolean {
  if (node.type !== 'object_creation_expression') {
    return false;
  }
  const name = node.namedChildren[0]?.text ?? '';
  return name.slice(name.lastIndexOf('\\') + 1).toLowerCase() === className.toLowerCase();
}

function isRequire(node: Node): boolean {
  return /^(require|include)(_once)?_expression$/.test(node.type);
}

function unparenthesized(node: Node | null): Node | undefined {
  return node?.type === 'parenthesized_expression' ? (node.namedChildren[0] ?? undefined) : (node ?? undefined);
}

function isUnder(file: string, root: string): boolean {
  const base = root.replace(/\/$/, '');
  return file === base || file.startsWith(`${base}/`);
}

function dirOf(file: string): string {
  return path.posix.dirname(normalizePath(file));
}

/** Where [path] points: a literal against [runDirectory], `__DIR__ . '…'` against [dir], the file's own directory. */
export function resolvePath(path: PathExpression, runDirectory: string, dir: string): string {
  return path.afterDir ? resolveAgainst(dir, path.value.replace(/^[\\/]/, '')) : resolveAgainst(runDirectory, path.value);
}

/** [target] against [directory], normalised; an absolute [target] as it is. */
export function resolveAgainst(directory: string, target: string): string {
  const normalized = normalizePath(target);
  if (normalized.startsWith('/') || /^[a-z]:\//.test(normalized)) {
    return path.posix.normalize(normalized);
  }
  return path.posix.join(normalizePath(directory), normalized);
}
