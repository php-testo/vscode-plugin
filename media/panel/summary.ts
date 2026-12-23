import type { PanelState } from '../../src/panel/model/runModel';
import type { TestoStatus } from '../../src/panel/model/status';
import { element, statusIcon } from './dom';

const SVG = 'http://www.w3.org/2000/svg';
const RING_RADIUS = 6;
const RING_LENGTH = 2 * Math.PI * RING_RADIUS;

/** The summary row: ring or verdict, total, one counter per status, run time (criteria 3, 4, 6, 9–14). */
export function renderSummary(
  state: PanelState,
  filter: TestoStatus | null,
  onFilter: (status: TestoStatus | null) => void,
): HTMLElement {
  const row = element('div', 'summary');
  row.append(state.verdict === undefined ? ring(state.progress) : statusIcon(state.verdict));

  const { finished, total } = state.progress;
  const totalText = total === 0 ? `${String(finished)} total` : `${String(finished)}/${String(total)} total`;
  const totalButton = element('button', 'total', totalText);
  totalButton.title = state.totalTooltip;
  totalButton.addEventListener('click', () => {
    onFilter(null);
  });
  row.append(totalButton);

  for (const counter of state.counters) {
    const pressed = filter === counter.status;
    const button = element('button', 'counter', statusIcon(counter.status), `${String(counter.count)} ${counter.status}`);
    button.setAttribute('aria-pressed', String(pressed));
    button.title = `Click to show only ${counter.status} tests`;
    button.addEventListener('click', () => {
      onFilter(pressed ? null : counter.status);
    });
    row.append(button);
  }
  row.append(timeCell(state.time));
  return row;
}

/** The progress ring, filled finished/total; spinning while the total is not known. */
function ring(progress: PanelState['progress']): Element {
  const svg = document.createElementNS(SVG, 'svg');
  svg.setAttribute('class', progress.total === 0 ? 'ring indeterminate' : 'ring');
  svg.setAttribute('viewBox', '0 0 16 16');
  svg.setAttribute('role', 'progressbar');
  svg.setAttribute('aria-valuemin', '0');
  svg.setAttribute('aria-valuemax', String(progress.total));
  svg.setAttribute('aria-valuenow', String(progress.finished));
  const track = circle('ring-track');
  const bar = circle('ring-bar');
  const share = progress.total === 0 ? 0.25 : progress.finished / progress.total;
  bar.setAttribute('stroke-dasharray', `${(share * RING_LENGTH).toFixed(2)} ${RING_LENGTH.toFixed(2)}`);
  svg.append(track, bar);
  return svg;
}

function circle(className: string): SVGCircleElement {
  const shape = document.createElementNS(SVG, 'circle');
  shape.setAttribute('class', className);
  shape.setAttribute('cx', '8');
  shape.setAttribute('cy', '8');
  shape.setAttribute('r', String(RING_RADIUS));
  return shape;
}

/** The run time, with a tooltip table of its phases that shows on hover and on focus. */
function timeCell(time: PanelState['time']): HTMLElement {
  const table = element('table', 'tooltip');
  table.setAttribute('role', 'tooltip');
  for (const line of time.tooltip) {
    const row = element('tr', line.bold ? 'bold' : '', element('td', 'label', line.label), element('td', 'value', line.value));
    table.append(row);
  }
  const cell = element('span', 'time', element('span', '', time.text), table);
  cell.tabIndex = 0;
  return cell;
}
