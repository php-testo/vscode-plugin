import type { Parser } from 'web-tree-sitter';
import { normalizePath } from '../testo/locationHint';
import type { RunScope } from '../testo/runScope';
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
    .map((attribute) => ({
      line: attribute.line,
      title: `Run group ${attribute.groups.join(', ')}`,
      scope: { kind: 'group', groups: attribute.groups },
    }));
}

/**
 * «Run suite X» above each `new SuiteConfig` with a literal name in a file the config reaches, and «Run all» above the
 * `new ApplicationConfig` of the config file itself (`K:launch/TestoRunContexts.kt:62-75`).
 */
function configLenses({ file, source, parser, config }: LensInput): RunLens[] {
  const path = normalizePath(file);
  if (config === undefined || !config.reached.includes(path)) {
    return [];
  }
  const tree = parser.parse(source);
  if (tree === null) {
    return [];
  }
  try {
    const isRoot = path === normalizePath(config.configFile);
    return tree.rootNode.descendantsOfType('object_creation_expression').flatMap((node): RunLens[] => {
      const line = node.startPosition.row;
      if (isRoot && isNew(node, 'ApplicationConfig')) {
        return [{ line, title: 'Run all', scope: { kind: 'config', config: config.configFile } }];
      }
      const suite = isNew(node, 'SuiteConfig') ? stringLiteral(argumentAt(argumentsOf(node), 0, 'name')) : undefined;
      return suite === undefined ? [] : [{ line, title: `Run suite ${suite}`, scope: { kind: 'suite', config: config.configFile, suite } }];
    });
  } finally {
    tree.delete();
  }
}
