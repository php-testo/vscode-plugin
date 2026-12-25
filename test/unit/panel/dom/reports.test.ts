// @vitest-environment testo-happy-dom
import { beforeEach, describe, expect, it } from 'vitest';
import { createPanel, type Panel } from '../../../../media/panel/panel';
import { RunModel, type PanelState } from '../../../../src/panel/model/runModel';
import type { WebviewMessage } from '../../../../src/panel/protocol';
import type { ReportButton } from '../../../../src/testo/reportButton';

const OPEN_WAYS = [
  { action: 'tab', label: 'Open in VS Code', enabled: true },
  { action: 'browser', label: 'Open in Browser', enabled: true },
] as const;
const WAITING: ReportButton = {
  path: '/r/p0/report.html',
  label: 'HTML report',
  look: 'waiting',
  tooltip: 'Waiting for the test run to finish',
  menu: OPEN_WAYS,
};
const ARMED: ReportButton = {
  path: '/r/p1/report.html',
  label: 'HTML report 2',
  look: 'armed',
  tooltip: 'The report will open when the run finishes — click to cancel',
  menu: OPEN_WAYS,
};
const READY: ReportButton = {
  path: '/r/p0/report.html',
  label: 'HTML report',
  look: 'ready',
  tooltip: 'Open the report',
  menu: [
    ...OPEN_WAYS,
    { action: 'reveal', label: 'Reveal in File Explorer', enabled: true },
    { action: 'copy', label: 'Copy Path', enabled: true },
  ],
};
const MISSING: ReportButton = {
  path: '/r/p1/report.html',
  label: 'HTML report 2',
  look: 'missing',
  tooltip: 'Testo announced this report but did not write it in this run',
  menu: OPEN_WAYS.map((item) => ({ ...item, enabled: false })),
};

function stateWith(reports: readonly ReportButton[]): PanelState {
  const model = new RunModel(() => 0);
  model.runStarted(['C:/project']);
  model.setReports(reports);
  return model.state();
}

let container: HTMLElement;
let posted: WebviewMessage[];
let panel: Panel;

function show(state: PanelState): void {
  panel.receive({ type: 'state', run: 1, state, view: { filter: null, selected: null, minLevel: 'info' }, runnable: [] });
}

const buttons = (): HTMLButtonElement[] => [...container.querySelectorAll<HTMLButtonElement>('.summary button.report-open')];
const arrows = (): HTMLButtonElement[] => [...container.querySelectorAll<HTMLButtonElement>('.summary button.report-arrow')];
const menuItems = (): HTMLButtonElement[] => [...container.querySelectorAll<HTMLButtonElement>('.report-menu [role="menuitem"]')];

beforeEach(() => {
  document.body.innerHTML = '<div id="panel"></div>';
  container = document.getElementById('panel') as HTMLElement;
  posted = [];
  panel = createPanel(container, (message) => posted.push(message));
});

describe('report buttons (S5 criteria 15–17)', () => {
  it('ends the summary row with one button per report, labelled with its name, its look and tooltip', () => {
    show(stateWith([WAITING, ARMED]));

    const cells = [...container.querySelectorAll('.summary > *')];
    expect(cells.at(-1)?.classList.contains('reports')).toBe(true);
    expect(buttons().map((button) => [button.textContent, button.title, button.closest('.report')?.getAttribute('data-look')])).toEqual([
      ['HTML report', 'Waiting for the test run to finish', 'waiting'],
      ['HTML report 2', 'The report will open when the run finishes — click to cancel', 'armed'],
    ]);
    expect(buttons()[0]?.querySelector('.codicon-indent')).not.toBeNull();
  });

  it('shows blue and grey buttons once the run ended', () => {
    show(stateWith([READY, MISSING]));

    expect(buttons().map((button) => [button.closest('.report')?.getAttribute('data-look'), button.title])).toEqual([
      ['ready', 'Open the report'],
      ['missing', 'Testo announced this report but did not write it in this run'],
    ]);
  });

  it('shows no report cell without reports', () => {
    show(stateWith([]));

    expect(container.querySelector('.summary .reports')).toBeNull();
  });
});

describe('a click on a report button (criterion 18)', () => {
  it('posts a press with the report path', () => {
    show(stateWith([WAITING, ARMED]));

    buttons()[1]?.click();

    expect(posted.at(-1)).toEqual({ type: 'report', path: ARMED.path, action: 'press' });
  });
});

describe('a report button menu (criterion 19)', () => {
  it('opens under the arrow with the entries of that report; an entry posts its action and closes the menu', () => {
    show(stateWith([READY, MISSING]));

    arrows()[0]?.click();

    expect(menuItems().map((item) => [item.textContent, item.disabled])).toEqual([
      ['Open in VS Code', false],
      ['Open in Browser', false],
      ['Reveal in File Explorer', false],
      ['Copy Path', false],
    ]);
    expect(arrows()[0]?.getAttribute('aria-expanded')).toBe('true');

    menuItems()[2]?.click();

    expect(posted.at(-1)).toEqual({ type: 'report', path: READY.path, action: 'reveal' });
    expect(menuItems()).toEqual([]);
  });

  it('greys out the entries a report the run did not write cannot do', () => {
    show(stateWith([READY, MISSING]));

    arrows()[1]?.click();

    expect(menuItems().map((item) => item.disabled)).toEqual([true, true]);
  });

  it('stays open across the next state and shows the entries it brings', () => {
    show(stateWith([WAITING]));
    arrows()[0]?.click();

    show(stateWith([READY]));

    expect(menuItems().map((item) => item.textContent)).toEqual(['Open in VS Code', 'Open in Browser', 'Reveal in File Explorer', 'Copy Path']);
  });

  it('closes on Escape, on a click elsewhere, and on a second click of the arrow', () => {
    show(stateWith([WAITING]));

    arrows()[0]?.click();
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(menuItems()).toEqual([]);

    arrows()[0]?.click();
    document.body.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(menuItems()).toEqual([]);

    arrows()[0]?.click();
    arrows()[0]?.click();
    expect(menuItems()).toEqual([]);
  });

  it('closes when the next run has no such report', () => {
    show(stateWith([WAITING]));
    arrows()[0]?.click();

    show(stateWith([]));

    expect(menuItems()).toEqual([]);
  });
});
