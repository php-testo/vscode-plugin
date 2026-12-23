/**
 * The fewest items that run everything under [roots] except [excluded]: an item with nothing excluded under it is
 * taken whole, an excluded one is dropped, and any other is replaced by its children. Testo has no option to leave a
 * test out, so a run with exclusions selects what remains.
 */
export function selectTests<T>(roots: readonly T[], excluded: ReadonlySet<T>, childrenOf: (item: T) => readonly T[]): T[] {
  const holdsExcluded = (item: T): boolean => childrenOf(item).some((child) => excluded.has(child) || holdsExcluded(child));
  const select = (item: T): T[] => {
    if (excluded.has(item)) {
      return [];
    }
    return holdsExcluded(item) ? childrenOf(item).flatMap(select) : [item];
  };
  return roots.flatMap(select);
}
