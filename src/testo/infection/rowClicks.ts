/** `workbench.list.openMode`: whether a list opens an element on a single or a double click. */
export type ListOpenMode = 'singleClick' | 'doubleClick';

/** Two clicks on one row within this many milliseconds are a double-click (spec S18, assumption 2). */
export const DOUBLE_CLICK_MS = 500;

/**
 * Tells a double-click on a tree row from the calls of its command (spec S18, criteria 7, 8). The tree runs the command
 * on each click and on the dblclick while it opens on a single click, and only on a double-click otherwise.
 */
export class RowClicks {
  private last: { readonly row: string; readonly at: number } | undefined;

  constructor(private readonly now: () => number) {}

  /** The command of [row] ran: whether this is a double-click on it. */
  click(row: string, mode: ListOpenMode): boolean {
    if (mode === 'doubleClick') {
      this.last = undefined;
      return true;
    }
    const at = this.now();
    const twice = this.last !== undefined && this.last.row === row && at - this.last.at <= DOUBLE_CLICK_MS;
    this.last = twice ? undefined : { row, at };
    return twice;
  }
}

/** The open mode as the setting holds it; anything else is VS Code's default, a single click. */
export function listOpenMode(value: unknown): ListOpenMode {
  return value === 'doubleClick' ? 'doubleClick' : 'singleClick';
}
