/** How far ahead a new child is looked for among the old ones: enough for a few rows inserted or removed at once. */
const LOOKAHEAD = 16;

/**
 * Makes [next] the children of [parent], keeping each old child that is equal to the new one in its place, so a
 * click, the focus or a hover on an element that did not change survives the host's posts.
 *
 * Equality is the DOM's `isEqualNode`, which ignores listeners and properties: an element given here must carry in
 * its attributes and text everything its listeners act on, or a kept element acts on the old data.
 */
export function patchChildren(parent: Element, next: readonly Node[]): void {
  const children = parent.childNodes;
  next.forEach((child, cursor) => {
    const match = matchAhead(children, cursor, child);
    if (match < 0) {
      parent.insertBefore(child, children[cursor] ?? null);
      return;
    }
    for (let stale = 0; stale < match; stale++) {
      children[cursor]?.remove();
    }
  });
  while (parent.childNodes.length > next.length) {
    parent.lastChild?.remove();
  }
}

/** How many old children from [cursor] on come before one equal to [child]; -1 when none does within the lookahead. */
function matchAhead(children: NodeListOf<ChildNode>, cursor: number, child: Node): number {
  for (let offset = 0; offset < LOOKAHEAD; offset++) {
    const candidate = children[cursor + offset];
    if (candidate === undefined) {
      return -1;
    }
    if (candidate.isEqualNode(child)) {
      return offset;
    }
  }
  return -1;
}
