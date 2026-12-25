import type { PanelState } from '../../src/panel/model/runModel';
import { placePopup } from '../../src/panel/model/popupPlacement';
import { element } from './dom';

type TooltipLines = PanelState['time']['tooltip'];

/**
 * The run time's table of phases (#630). It is one fixed element outside the summary row, placed inside the view
 * next to the time cell it opens for, so the view clips it nowhere. It is no child of the time cell, which keeps the
 * cell equal from post to post and so kept by patchChildren.
 */
export class TimeTooltip {
  readonly element: HTMLTableElement = element('table', 'tooltip');
  private lines: TooltipLines = [];
  private anchor: HTMLElement | undefined;

  constructor() {
    this.element.setAttribute('role', 'tooltip');
    this.element.id = 'time-tooltip';
    this.element.hidden = true;
  }

  /** Takes the lines of the latest state; an open table shows them at [anchor], the time cell now on the page. */
  render(lines: TooltipLines, anchor: HTMLElement | undefined): void {
    this.lines = lines;
    if (this.anchor === undefined) {
      return;
    }
    if (anchor === undefined) {
      this.close();
      return;
    }
    this.open(anchor);
  }

  open(anchor: HTMLElement): void {
    this.anchor = anchor;
    this.element.replaceChildren(
      ...this.lines.map((line) =>
        element('tr', line.bold ? 'bold' : '', element('td', 'label', line.label), element('td', 'value', line.value)),
      ),
    );
    this.element.hidden = false;
    const view = document.documentElement;
    const at = placePopup(anchor.getBoundingClientRect(), this.element.getBoundingClientRect(), {
      width: view.clientWidth,
      height: view.clientHeight,
    });
    this.element.style.left = `${String(at.left)}px`;
    this.element.style.top = `${String(at.top)}px`;
  }

  close(): void {
    this.anchor = undefined;
    this.element.hidden = true;
  }
}
