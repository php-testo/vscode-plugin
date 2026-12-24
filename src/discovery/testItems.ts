import type { TestLocation } from '../testo/locationHint';
import type { FoundChild, FoundClass, FoundTest, FoundTests } from './findTests';

/** A Test Explorer item to make, without the VS Code API. */
export interface ItemSpec {
  readonly location: TestLocation;
  readonly label: string;
  /** The file the item opens: its own, or the file that declares an inherited test. */
  readonly file: string;
  /** Zero-based lines of the declaration's name and of the end of its body. */
  readonly line: number;
  readonly endLine: number;
  readonly tags: readonly string[];
  /** For a method or function item: the kinds it is a test of (S6 criterion 4). */
  readonly kinds?: readonly string[];
  /** For an item of an abstract class: the tests Testo runs for it, one per subclass it is a test in (spec S2, 23). */
  readonly runsIn?: readonly TestLocation[];
  readonly children: readonly ItemSpec[];
}

/**
 * The items under the file item of [path], from the tests found in it. An inherited test takes its id from [path] and
 * its class, and opens where it is declared (spec S2, criteria 21, 22).
 */
export function itemsOf(path: string, found: FoundTests): ItemSpec[] {
  return [
    ...found.classes.map((cls) => classItem(path, cls)),
    ...found.functions.map((fn) => testItem({ path, symbol: fn.fqn }, fn.name, path, fn, undefined)),
  ];
}

function classItem(path: string, cls: FoundClass): ItemSpec {
  const location = cls.runType === undefined ? { path, symbol: cls.fqn } : { path, symbol: cls.fqn, runType: cls.runType };
  const methods = cls.methods.map((method) => {
    const copies = method.runsIn?.map((copy) => ({ path: copy.path, symbol: copy.fqn, member: method.name }));
    return testItem({ path, symbol: cls.fqn, member: method.name }, method.name, method.declaredIn ?? path, method, copies);
  });
  const copies = cls.abstract === true ? methods.flatMap((method) => method.runsIn ?? []) : undefined;
  return { location, label: cls.name, file: path, line: cls.line, endLine: cls.endLine, tags: [], children: methods, ...runsIn(copies) };
}

function testItem(location: TestLocation, label: string, file: string, test: FoundTest, copies: TestLocation[] | undefined): ItemSpec {
  const { line, endLine, tags, kinds } = test;
  const children = test.children.map((child) => childItem(location, child, file, tags, copies));
  return { location, label, file, line, endLine, tags, kinds, children, ...runsIn(copies) };
}

function childItem(
  test: TestLocation,
  child: FoundChild,
  file: string,
  tags: readonly string[],
  copies: TestLocation[] | undefined,
): ItemSpec {
  const own = {
    ...(child.coordinates === undefined ? {} : { coordinates: child.coordinates }),
    ...(child.kind === undefined ? {} : { kind: child.kind }),
  };
  const childCopies = copies?.map((copy) => ({ ...copy, ...own }));
  return {
    location: { ...test, ...own },
    label: child.label,
    file,
    line: child.line,
    endLine: child.endLine,
    tags,
    children: child.children.map((grandchild) => childItem(test, grandchild, file, tags, copies)),
    ...runsIn(childCopies),
  };
}

function runsIn(copies: TestLocation[] | undefined): { runsIn?: readonly TestLocation[] } {
  return copies === undefined ? {} : { runsIn: copies };
}
