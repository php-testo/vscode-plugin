import type { Parser } from 'web-tree-sitter';
import { normalizePath } from '../testo/locationHint';
import { scopeTitle, type RunScope } from '../testo/runScope';
import { readDeclarations, type DeclaredAttribute } from './declarations';
import { argumentAt, argumentsOf, stringLiteral } from './phpValues';
import { isNew } from './testoConfig';
import { TestoAttributes } from './testoRules';

/** A «Run …» lens: the zero-based line it stands above, its title and what it runs. */
export interface RunLens {
  readonly line: number;
  readonly title: string;
  readonly scope: RunScope;
}

/** The Testo config file of the file's folder and the files reading it reached, the config file included. */
export interface ConfigReach {
  readonly configFile: string;
  readonly reached: readonly string[];
}

export interface LensInput {
  readonly file: string;
  readonly source: string;
  readonly parser: Parser;
  /** The folder's working directory, whose `vendor/` holds no config file to run. */
  readonly runDirectory: string;
  /** Undefined when the folder has no config file. */
  readonly config: ConfigReach | undefined;
}

/** The lenses of one file in source order (spec S2, criteria 29–31). */
export function runLenses(input: LensInput): RunLens[] {
  return [...groupLenses(input), ...configLenses(input)].sort((a, b) => a.line - b.line);
}

/** «Run group a, b» above each Testo `#[Group]` with a literal name (`K:launch/TestoRunContexts.kt:76-88`). */
function groupLenses({ source, parser }: LensInput): RunLens[] {
  const declarations = readDeclarations(source, parser);
  const attributes: DeclaredAttribute[] = [
    ...declarations.classes.flatMap((cls) => [...cls.attributes, ...cls.methods.flatMap((method) => method.attributes)]),
    ...declarations.functions.flatMap((fn) => fn.attributes),
  ];
  return attributes
    .filter((attribute) => attribute.name === TestoAttributes.group && attribute.groups.length > 0)
    .map((attribute) => lens(attribute.line, { kind: 'group', groups: attribute.groups }));
}

/**
 * «Run all» above each `new ApplicationConfig` and «Run suite X» above each `new SuiteConfig` with a literal name,
 * both run with the file itself as `--config`, as IDEA runs any config file (`K:launch/TestoRunContexts.kt:62-75`;
 * spec S19, criteria 1, 2). A file with no `new ApplicationConfig`, which Testo refuses as `--config`, runs its suites
 * through the folder's config file, and only when that reaches it (criteria 3, 4). A file under the `vendor/` of the
 * run directory, such as a package's test that builds a config, never runs as itself (criterion 1).
 */
function configLenses({ file, source, parser, runDirectory, config }: LensInput): RunLens[] {
  const tree = parser.parse(source);
  if (tree === null) {
    return [];
  }
  try {
    const created = tree.rootNode.descendantsOfType('object_creation_expression');
    const runsItself = created.some((node) => isNew(node, 'ApplicationConfig')) && !isUnderVendor(file, runDirectory);
    const configFile = runsItself
      ? file
      : config !== undefined && config.reached.includes(normalizePath(file))
        ? config.configFile
        : undefined;
    if (configFile === undefined) {
      return [];
    }
    return created.flatMap((node): RunLens[] => {
      const line = node.startPosition.row;
      if (isNew(node, 'ApplicationConfig')) {
        return runsItself ? [lens(line, { kind: 'config', config: configFile })] : [];
      }
      const suite = isNew(node, 'SuiteConfig') ? stringLiteral(argumentAt(argumentsOf(node), 0, 'name')) : undefined;
      return suite === undefined ? [] : [lens(line, { kind: 'suite', config: configFile, suite })];
    });
  } finally {
    tree.delete();
  }
}

function isUnderVendor(file: string, runDirectory: string): boolean {
  return normalizePath(file).startsWith(`${normalizePath(runDirectory).replace(/\/$/, '')}/vendor/`);
}

function lens(line: number, scope: RunScope): RunLens {
  return { line, title: scopeTitle(scope), scope };
}
