import type { TestLocation } from '../testo/locationHint';
import type { MergedFile } from './merge';

/**
 * The key of the test a coverage-xml `<covered by>` name names (criterion 16): `Class::method` the method of `\Class`,
 * a name with no `::` the function of that FQN. PHP ignores case in both. Undefined for a malformed name.
 */
export function keyOfCoveringName(name: string): string | undefined {
  const separator = name.lastIndexOf('::');
  if (separator < 0) {
    return name.trim() === '' ? undefined : keyOf(name, undefined);
  }
  const cls = name.slice(0, separator);
  const method = name.slice(separator + 2);
  return cls === '' || method === '' ? undefined : keyOf(cls, method);
}

/**
 * The key of a Test Explorer item that a covering test can name: a method or function item ([isTest]), not a kind
 * child or data set under it, nor a class or file item.
 */
export function keyOfItem(location: TestLocation, isTest: boolean): string | undefined {
  if (!isTest || location.symbol === undefined || location.kind !== undefined || location.coordinates !== undefined) {
    return undefined;
  }
  return keyOf(location.symbol, location.member);
}

function keyOf(symbol: string, member: string | undefined): string {
  const fqn = `\\${symbol.replace(/^\\/, '')}`.toLowerCase();
  return member === undefined ? fqn : `${fqn}::${member.toLowerCase()}`;
}

/** The items of [file]'s covering tests, each once, in line order; a name with no item in [items] is left out. */
export function coveringTests<T>(file: MergedFile, items: ReadonlyMap<string, T>): T[] {
  return [...new Set([...testsByLine(file, items).values()].flat())];
}

/** The one-based lines of [file] the test with [key] covers, in order (criterion 17). */
export function linesOfTest(file: MergedFile, key: string): number[] {
  return [...file.tests]
    .filter(([, names]) => [...names].some((name) => keyOfCoveringName(name) === key))
    .map(([line]) => line)
    .sort((a, b) => a - b);
}

/** The items covering each one-based line of [file], each once, in line order; lines with none are left out. */
export function testsByLine<T>(file: MergedFile, items: ReadonlyMap<string, T>): Map<number, T[]> {
  const byLine = new Map<number, T[]>();
  for (const [line, names] of [...file.tests].sort(([a], [b]) => a - b)) {
    const found = new Set<T>();
    for (const name of names) {
      const key = keyOfCoveringName(name);
      const item = key === undefined ? undefined : items.get(key);
      if (item !== undefined) {
        found.add(item);
      }
    }
    if (found.size > 0) {
      byLine.set(line, [...found]);
    }
  }
  return byLine;
}
