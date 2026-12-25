import { describe, expect, it } from 'vitest';
import { placePopup } from '../../../src/panel/model/popupPlacement';

// #630: the run time's breakdown opened at the left edge of the time and ran past the right edge of the narrow
// sidebar, which cut its values off. The popup must stay inside the view.

const viewport = { width: 300, height: 400 };

describe('placePopup', () => {
  it('opens below the anchor at its left edge when it fits', () => {
    const anchor = { left: 20, top: 10, right: 80, bottom: 30 };
    expect(placePopup(anchor, { width: 150, height: 100 }, viewport)).toEqual({ left: 20, top: 30 });
  });

  it('moves left so its right edge meets the view’s right edge, as the time near that edge needs', () => {
    // The screenshot of #630: the time «16.16 sec» ends at the right of a 300 px view.
    const anchor = { left: 230, top: 10, right: 290, bottom: 30 };
    expect(placePopup(anchor, { width: 150, height: 100 }, viewport)).toEqual({ left: 150, top: 30 });
  });

  it('starts at the view’s left edge when it is wider than the view', () => {
    const anchor = { left: 230, top: 10, right: 290, bottom: 30 };
    expect(placePopup(anchor, { width: 340, height: 100 }, viewport)).toEqual({ left: 0, top: 30 });
  });

  it('opens above the anchor when it does not fit below but fits above', () => {
    const anchor = { left: 20, top: 350, right: 80, bottom: 370 };
    expect(placePopup(anchor, { width: 150, height: 100 }, viewport)).toEqual({ left: 20, top: 250 });
  });

  it('moves up until its bottom meets the view’s bottom when it fits neither below nor above', () => {
    const anchor = { left: 20, top: 50, right: 80, bottom: 70 };
    expect(placePopup(anchor, { width: 150, height: 380 }, viewport)).toEqual({ left: 20, top: 20 });
  });

  it('starts at the view’s top when it is taller than the view', () => {
    const anchor = { left: 20, top: 50, right: 80, bottom: 70 };
    expect(placePopup(anchor, { width: 150, height: 450 }, viewport)).toEqual({ left: 20, top: 0 });
  });
});
