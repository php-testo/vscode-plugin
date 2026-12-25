// @vitest-environment testo-happy-dom
import { beforeEach, describe, expect, it } from 'vitest';
import { createPanel, type Panel } from '../../../../media/panel/panel';
import { RunModel } from '../../../../src/panel/model/runModel';
import type { WebviewMessage } from '../../../../src/panel/protocol';

let container: HTMLElement;
let posted: WebviewMessage[];
let panel: Panel;

const button = (title: string): HTMLButtonElement => {
  const found = [...container.querySelectorAll<HTMLButtonElement>('.toolbar button')].find((each) => each.title === title);
  if (found === undefined) {
    throw new Error(`no toolbar button «${title}»`);
  }
  return found;
};
const menu = (): HTMLElement | null => container.querySelector<HTMLElement>('.toolbar-menu:not([hidden])');
const entries = (): HTMLButtonElement[] => [...(menu()?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]') ?? [])];
const entry = (label: string): HTMLButtonElement | undefined => entries().find((each) => each.textContent === label);

beforeEach(() => {
  document.body.innerHTML = '<div id="panel"></div>';
  container = document.getElementById('panel') as HTMLElement;
  posted = [];
  panel = createPanel(container, (message) => posted.push(message), 'tests');
});

describe('Run All split button (S13 criteria 4, 5)', () => {
  it('opens a menu with the five ways to run all tests from its arrow', () => {
    const more = button('More ways to run all tests');
    expect(menu()).toBeNull();
    expect(more.getAttribute('aria-haspopup')).toBe('menu');

    more.click();

    expect(entries().map((each) => each.textContent)).toEqual([
      'Run All Tests',
      'Debug All Tests',
      'Run All Tests with Coverage',
      'Run All Tests with Mutation',
      'Run All Tests with Configuration…',
    ]);
    expect(more.getAttribute('aria-expanded')).toBe('true');
  });

  it('posts the command of the picked entry and closes the menu', () => {
    button('More ways to run all tests').click();

    entry('Run All Tests with Coverage')?.click();

    expect(posted.at(-1)).toEqual({ type: 'command', command: 'testo.runAll.coverage' });
    expect(menu()).toBeNull();
  });

  it('maps every entry to its command', () => {
    const commands: string[] = [];
    for (const label of ['Run All Tests', 'Debug All Tests', 'Run All Tests with Coverage', 'Run All Tests with Mutation', 'Run All Tests with Configuration…']) {
      button('More ways to run all tests').click();
      entry(label)?.click();
      const last = posted.at(-1);
      commands.push(last?.type === 'command' ? last.command : '');
    }
    expect(commands).toEqual(['testo.runAll.run', 'testo.runAll.debug', 'testo.runAll.coverage', 'testo.runAll.mutation', 'testo.runAll.withConfiguration']);
  });

  it('closes the menu on Escape, on a click outside it and on a second click of its arrow', () => {
    const more = button('More ways to run all tests');
    more.click();
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(menu()).toBeNull();
    expect(more.getAttribute('aria-expanded')).toBe('false');

    more.click();
    document.body.click();
    expect(menu()).toBeNull();

    more.click();
    more.click();
    expect(menu()).toBeNull();
  });

  it('marks both parts as the runAll section of the native context menu', () => {
    for (const title of ['Run All Tests', 'More ways to run all tests']) {
      expect(JSON.parse(button(title).dataset['vscodeContext'] ?? '{}')).toEqual({ webviewSection: 'runAll', preventDefaultContextMenuItems: true });
    }
  });
});

describe('Rerun split button (S13 criterion 7)', () => {
  beforeEach(() => {
    panel.receive({ type: 'toolbar', toolbar: { stop: false, rerunFailed: false, rerun: true } });
  });

  it('repeats the shown run in its own kind from its main part, as Repeat Run does', () => {
    button('Rerun').click();

    expect(posted.at(-1)).toEqual({ type: 'command', command: 'testo.history.repeat' });
  });

  it('offers Rerun, Rerun with Debugger, Rerun with Coverage and Rerun with Mutation, each with its command', () => {
    button('More ways to rerun').click();
    expect(entries().map((each) => each.textContent)).toEqual(['Rerun', 'Rerun with Debugger', 'Rerun with Coverage', 'Rerun with Mutation']);

    entry('Rerun with Debugger')?.click();

    expect(posted.at(-1)).toEqual({ type: 'command', command: 'testo.rerun.debug' });
  });

  it('closes its open menu when the host disables Rerun: a run started', () => {
    button('More ways to rerun').click();
    expect(menu()).not.toBeNull();

    panel.receive({ type: 'toolbar', toolbar: { stop: true, rerunFailed: false, rerun: false } });

    expect(menu()).toBeNull();
  });

  it('shows one menu at a time', () => {
    button('More ways to rerun').click();
    button('More ways to run all tests').click();

    expect(container.querySelectorAll('.toolbar-menu:not([hidden])')).toHaveLength(1);
    expect(entries()).toHaveLength(5);
  });
});

describe('one menu on the page (S13 criteria 4, 7; S5 criterion 19)', () => {
  const reportArrow = (): HTMLButtonElement | null => container.querySelector<HTMLButtonElement>('.report-arrow');
  const reportMenuOpen = (): boolean => container.querySelector('.report-menu:not([hidden])') !== null;

  beforeEach(() => {
    const model = new RunModel(() => 0);
    model.runStarted(['C:/project']);
    model.setReports([{ path: '/r/p0/report.html', label: 'HTML report', look: 'waiting', tooltip: 'Waiting', menu: [{ action: 'tab', label: 'Open in VS Code', enabled: true }] }]);
    panel.receive({ type: 'state', run: 1, state: model.state(), view: { filter: null, selected: null, minLevel: 'info' }, runnable: [] });
  });

  it('closes the report menu when a toolbar menu opens', () => {
    reportArrow()?.click();
    expect(reportMenuOpen()).toBe(true);

    button('More ways to run all tests').click();

    expect(reportMenuOpen()).toBe(false);
    expect(menu()).not.toBeNull();
  });

  it('closes a toolbar menu when the report menu opens', () => {
    button('More ways to run all tests').click();

    reportArrow()?.click();

    expect(menu()).toBeNull();
    expect(reportMenuOpen()).toBe(true);
  });
});

describe('the place of a toolbar menu', () => {
  it('stays inside the view at its right edge', () => {
    const more = button('More ways to run all tests');
    more.getBoundingClientRect = () => ({ left: 180, right: 192, top: 0, bottom: 22, width: 12, height: 22, x: 180, y: 0, toJSON: () => ({}) });
    Object.defineProperty(document.documentElement, 'clientWidth', { configurable: true, value: 200 });
    Object.defineProperty(document.documentElement, 'clientHeight', { configurable: true, value: 600 });
    const element = container.querySelector<HTMLElement>('.toolbar-menu');
    if (element !== null) {
      element.getBoundingClientRect = () => ({ left: 0, right: 150, top: 0, bottom: 120, width: 150, height: 120, x: 0, y: 0, toJSON: () => ({}) });
    }

    more.click();

    expect(menu()?.style.left).toBe('50px');
    expect(menu()?.style.top).toBe('22px');
  });
});
