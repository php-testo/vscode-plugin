/** A box in view coordinates, as getBoundingClientRect gives it. */
export interface Box {
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
}

export interface Size {
  readonly width: number;
  readonly height: number;
}

/**
 * Where a popup of [size] opens for [anchor] so that it stays inside [viewport]: below the anchor at its left edge,
 * moved left at the right edge, above the anchor when it fits only there. A popup larger than the view starts at its
 * top left corner.
 */
export function placePopup(anchor: Box, size: Size, viewport: Size): { left: number; top: number } {
  const left = Math.max(0, Math.min(anchor.left, viewport.width - size.width));
  let top = anchor.bottom;
  if (top + size.height > viewport.height) {
    top = anchor.top - size.height >= 0 ? anchor.top - size.height : Math.max(0, viewport.height - size.height);
  }
  return { left, top };
}
