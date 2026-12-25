// @vitest-environment testo-happy-dom
import { readFileSync } from 'node:fs';
import * as path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createPanel, type Panel } from '../../../../media/panel/panel';
import { RunModel, type PanelState } from '../../../../src/panel/model/runModel';

// #630: in the narrow sidebar the run time's breakdown opened at the left edge of the time and ran past the right
// edge of the view, which cut its values off («Total 1…»). It now opens inside the view.

const lines = readFileSync(path.join(__dirname, '../../../fixtures/teamcity/fail.txt'), 'utf8').split(/\r?\n/);

/** fail.txt run to its end at [endedAt] ms. */
function finishedRun(endedAt: number): PanelState {
  let now = 0;
  const model = new RunModel(() => now);
  model.runStarted(['C:/project']);
  model.processStarted(0, 'C:/project');
  for (const line of lines) {
    model.stdout(0, line);
  }
  now = endedAt;
  model.processExited(0, 1);
  model.runEnded(false);
  return model.state();
}

function rect(left: number, top: number, width: number, height: number): DOMRect {
  return { left, top, width, height, right: left + width, bottom: top + height, x: left, y: top, toJSON: () => ({}) };
}

let panel: Panel;
let tooltip: HTMLElement;

function show(state: PanelState): void {
  panel.receive({ type: 'state', run: 1, state, view: { filter: null, selected: null, minLevel: 'info' }, runnable: [] });
}

/** The time cell now on the page, given the box of «16.16 sec» at the right end of a 300 px wide sidebar. */
function time(): HTMLElement {
  const cell = document.querySelector<HTMLElement>('.time') as HTMLElement;
  vi.spyOn(cell, 'getBoundingClientRect').mockReturnValue(rect(230, 10, 60, 20));
  return cell;
}

const shown = (): boolean => getComputedStyle(tooltip).display !== 'none';
const at = (): string[] => [tooltip.style.left, tooltip.style.top];
const rows = (): string[] => [...tooltip.querySelectorAll('tr')].map((row) => row.textContent);

beforeEach(() => {
  const style = document.createElement('style');
  style.textContent = readFileSync(path.join(__dirname, '../../../../media/panel/panel.css'), 'utf8');
  document.head.replaceChildren(style);
  document.body.innerHTML = '<div id="panel" data-mode="tests"></div>';
  panel = createPanel(document.getElementById('panel') as HTMLElement, () => undefined, 'tests');
  show(finishedRun(16160));
  tooltip = document.getElementById('time-tooltip') as HTMLElement;
  vi.spyOn(tooltip, 'getBoundingClientRect').mockReturnValue(rect(0, 0, 150, 100));
  vi.spyOn(document.documentElement, 'clientWidth', 'get').mockReturnValue(300);
  vi.spyOn(document.documentElement, 'clientHeight', 'get').mockReturnValue(400);
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('run time breakdown (#630)', () => {
  it('is hidden until the time is hovered', () => {
    expect(shown()).toBe(false);
  });

  it('opens on hover as a fixed table outside the summary row, moved left to end at the view’s right edge', () => {
    time().dispatchEvent(new MouseEvent('mouseenter'));
    expect(shown()).toBe(true);
    expect(getComputedStyle(tooltip).position).toBe('fixed');
    expect(tooltip.closest('.summary')).toBeNull();
    expect(at()).toEqual(['150px', '30px']);
    expect(rows()[0]).toBe('Total16.16 sec');
  });

  it('opens on focus the same way, and closes when the focus or the pointer leaves', () => {
    time().dispatchEvent(new FocusEvent('focusin'));
    expect(at()).toEqual(['150px', '30px']);
    time().dispatchEvent(new FocusEvent('focusout'));
    expect(shown()).toBe(false);
    time().dispatchEvent(new MouseEvent('mouseenter'));
    time().dispatchEvent(new MouseEvent('mouseleave'));
    expect(shown()).toBe(false);
  });

  it('keeps the time cell and the open table when the next state arrives with the same time', () => {
    const cell = time();
    cell.dispatchEvent(new MouseEvent('mouseenter'));
    show(finishedRun(16160));
    expect(document.querySelector('.time')).toBe(cell);
    expect(shown()).toBe(true);
  });

  it('shows the new time in the open table when the next state brings one', () => {
    time().dispatchEvent(new MouseEvent('mouseenter'));
    show(finishedRun(17250));
    expect(shown()).toBe(true);
    expect(rows()[0]).toBe('Total17.25 sec');
  });
});
