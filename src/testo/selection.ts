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

/** [items] without those whose ancestor is among them: a selected ancestor already runs them. */
export function withoutCovered<T>(items: readonly T[], parentOf: (item: T) => T | undefined): T[] {
  const selected = new Set(items);
  const covered = (item: T): boolean => {
    for (let parent = parentOf(item); parent !== undefined; parent = parentOf(parent)) {
      if (selected.has(parent)) {
        return true;
      }
    }
    return false;
  };
  return items.filter((item) => !covered(item));
}
