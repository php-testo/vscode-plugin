import type { ImportScope } from '../discovery/importScope';

/** One completion item of spec S8, criteria 2 and 4: IDEA's live templates `test`, `data`, `bench`. */
export interface SnippetItem {
  readonly label: string;
  readonly description: string;
  /** The attribute class the body writes, fully qualified; `undefined` when it writes none. */
  readonly attribute: string | undefined;
  /** The snippet text, the attribute written as [attributeName]. */
  body(attributeName: string): string;
}

/** IDEA's bodies (`R:liveTemplates/Testo.xml`) with tab stops; `bench` gets the `callables` Testo requires (Q8). */
export const snippetItems: readonly SnippetItem[] = [
  {
    label: 'test',
    description: 'Testo: Create a new test method',
    attribute: '\\Testo\\Test',
    body: (name) => `#[${name}]\npublic function test\${1}()\n{\n\t\${2}\n}`,
  },
  {
    label: 'data',
    description: 'Testo: Create a new data provider',
    attribute: undefined,
    body: () => 'public static function ${1}(): iterable\n{\n\tyield ${2};\n}',
  },
  {
    label: 'bench',
    description: 'Testo: Create a new bench method',
    attribute: '\\Testo\\Bench',
    body: (name) => `#[${name}(callables: [\${3}])]\npublic function \${1}()\n{\n\t\${2};\n}`,
  },
];

/** The name to write for an attribute class and the `use` to add for it, if any. */
export interface AttributeImport {
  readonly name: string;
  readonly insert?: { readonly offset: number; readonly text: string };
}

/**
 * How to refer to [fqn] (with a leading backslash) in [scope] (spec S8, criterion 5, Q1): its alias when imported;
 * else its short name with a new `use` when that name is free; else the fully qualified name.
 */
export function attributeImport(scope: ImportScope, fqn: string): AttributeImport {
  const short = fqn.slice(fqn.lastIndexOf('\\') + 1);
  const imported = [...scope.imports.values()].find((entry) => entry.fqn.toLowerCase() === fqn.toLowerCase());
  if (imported !== undefined) {
    return { name: imported.alias };
  }
  if (scope.imports.has(short.toLowerCase()) || scope.declared.has(short.toLowerCase())) {
    return { name: fqn };
  }
  const statement = `use ${fqn.slice(1)};`;
  return { name: short, insert: { offset: scope.insertAt, text: scope.afterUse ? `\n${statement}` : `\n\n${statement}` } };
}
