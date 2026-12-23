import type { FoundChild, FoundTest, FoundTests } from '../../src/discovery/findTests';

/**
 * [found] as text, one line per item, lines one-based: a class or function with its fully qualified name, a method
 * with its name, a child with its id suffix and label; tags as `#tag`, a run type as `type=…`, an abstract class as
 * `abstract`, the file of an inherited method as `in <path>` and the copies of an abstract one as `runs in …`.
 */
export function renderTree(found: FoundTests): string[] {
  return [
    ...found.classes.flatMap((cls) => [
      `${cls.fqn} L${String(cls.line + 1)}${cls.runType === undefined ? '' : ` type=${cls.runType}`}${cls.abstract === true ? ' abstract' : ''}`,
      ...cls.methods.flatMap((method) => renderTest(method.name, method, '  ')),
    ]),
    ...found.functions.flatMap((fn) => renderTest(fn.fqn, fn, '')),
  ];
}

function renderTest(name: string, test: FoundTest, indent: string): string[] {
  const tags = test.tags.map((tag) => ` #${tag}`).join('');
  const from = test.declaredIn === undefined ? '' : ` in ${test.declaredIn}`;
  const copies = test.runsIn?.map((copy) => `${copy.path}::${copy.fqn}`).join(', ');
  const runsIn = copies === undefined ? '' : ` runs in ${copies}`;
  return [
    `${indent}${name} L${String(test.line + 1)}${tags}${from}${runsIn}`,
    ...test.children.flatMap((child) => renderChild(child, `${indent}  `)),
  ];
}

function renderChild(child: FoundChild, indent: string): string[] {
  const suffix = (child.coordinates === undefined ? '' : `:${child.coordinates}`) + (child.kind === undefined ? '' : `@${child.kind}`);
  return [
    `${indent}${suffix} "${child.label}" L${String(child.line + 1)}`,
    ...child.children.flatMap((grandchild) => renderChild(grandchild, `${indent}  `)),
  ];
}
