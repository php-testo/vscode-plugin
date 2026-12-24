/**
 * Whether a requested item would run nothing: an item of an abstract class, or a file whose every child is one. Testo
 * scans only the `--path` files and runs an abstract test only in a subclass (spec S2, criterion 23).
 */
export function runsOnlyInSubclasses(abstract: boolean, children: readonly boolean[]): boolean {
  return abstract || (children.length > 0 && children.every(Boolean));
}
