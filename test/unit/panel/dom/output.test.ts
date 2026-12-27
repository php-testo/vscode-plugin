// @vitest-environment testo-happy-dom
import { readFileSync } from 'node:fs';
import * as path from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import { createPanel, type Panel } from '../../../../media/panel/panel';
import { RunModel, type PanelState } from '../../../../src/panel/model/runModel';
import type { ViewState, WebviewMessage } from '../../../../src/panel/protocol';

const lines = readFileSync(path.join(__dirname, '../../../fixtures/teamcity/fail.txt'), 'utf8').split(/\r?\n/);

function stateOf(): PanelState {
  const model = new RunModel(() => 0);
  model.runStarted(['C:/project']);
  model.processStarted(0, 'C:/project');
  for (const line of lines) {
    model.stdout(0, line);
  }
  model.processExited(0, 1);
  model.runEnded(false);
  return model.state();
}

let container: HTMLElement;
let posted: WebviewMessage[];
let panel: Panel;
const state = stateOf();
const idOf = (name: string): string => Object.values(state.nodes).find((node) => node.name === name)?.id ?? '';

function show(view: Partial<ViewState> = {}): void {
  panel.receive({ type: 'state', run: 1, state, view: { filter: null, selected: null, minLevel: 'info', ...view }, runnable: [] });
}

const tabs = (): HTMLButtonElement[] => [...container.querySelectorAll<HTMLButtonElement>('[role="tab"]')];
const tabTitles = (): string[] => tabs().map((tab) => tab.textContent);
const content = (): HTMLElement => container.querySelector<HTMLElement>('.output-content') as HTMLElement;

beforeEach(() => {
  document.body.innerHTML = '<div id="panel"></div>';
  container = document.getElementById('panel') as HTMLElement;
  posted = [];
  panel = createPanel(container, (message) => posted.push(message));
});

describe('output tabs', () => {
  it('shows only Output with nothing selected, with the whole run in it (criterion 23)', () => {
    show();

    expect(tabTitles()).toEqual(['Output']);
    expect(tabs()[0]?.getAttribute('aria-selected')).toBe('true');
    expect(content().textContent).toContain('Test case failed: 1 test(s) failed');
  });

  it('shows only Output of the pressed counter\'s tests with nothing selected (criteria 10a, 23)', () => {
    show({ filter: 'passed' });

    expect(tabTitles()).toEqual(['Output']);
    expect(content().textContent).not.toContain('Failed assertion that `4` is the same as `5`');
  });

  it('builds Output, All and the channel tabs of a group (criterion 24)', () => {
    show({ selected: idOf('CalculatorTest [test]') });

    expect(tabTitles()).toEqual(['Output', 'All', 'Assert history']);
  });

  it('builds Output, All and the channel tabs of the whole run with the root selected, as a run starts (S22 4)', () => {
    show({ selected: 'root' });

    expect(tabTitles()).toEqual(['Output', 'All', 'Assert history']);
    expect(content().textContent).toContain('Test case failed: 1 test(s) failed');
  });

  it('starts each test of a group Output with its name as a link that selects it (criterion 29)', () => {
    show({ selected: idOf('CalculatorTest [test]') });
    const link = [...content().querySelectorAll<HTMLAnchorElement>('.output-test a.test-link')].find(
      (each) => each.textContent === 'failsOnPurpose',
    );

    link?.click();

    expect(posted).toContainEqual({ type: 'select', nodeId: idOf('failsOnPurpose') });
  });

  it('shows cards with #N, the channel in All, the test link and the level coloured by its group (criteria 30, 31)', () => {
    show({ selected: idOf('CalculatorTest [test]') });
    tabs().find((tab) => tab.textContent === 'All')?.click();
    const header = content().querySelector('.card .card-header');

    expect(header?.textContent.startsWith('#1 · assert-history · adds')).toBe(true);
    expect(header?.querySelector('.card-level')?.className).toBe('card-level level-info');
    expect(header?.querySelector('button.card-copy')?.textContent).toBe('Copy');
  });

  it('keeps the open tab when the next state arrives (criterion 26)', () => {
    show({ selected: idOf('CalculatorTest [test]') });
    tabs().find((tab) => tab.textContent === 'Assert history')?.click();
    show({ selected: idOf('CalculatorTest [test]') });

    expect(tabs().find((tab) => tab.getAttribute('aria-selected') === 'true')?.textContent).toBe('Assert history');
  });

  it('posts setLevel when the user picks a level in the picker (criterion 36)', () => {
    show();
    const picker = container.querySelector<HTMLSelectElement>('select.level-picker');
    expect([...(picker?.options ?? [])].map((option) => option.textContent)).toEqual([
      'Emergency +',
      'Alert +',
      'Critical +',
      'Error +',
      'Warning +',
      'Notice +',
      'Info +',
      'Debug +',
    ]);

    if (picker !== null) {
      picker.value = 'debug';
      picker.dispatchEvent(new Event('change'));
    }

    expect(posted).toContainEqual({ type: 'setLevel', level: 'debug' });
  });

  it('keeps the tab strip, the picker and the text that did not change when the next state arrives', () => {
    show({ selected: idOf('CalculatorTest [test]') });
    const tab = tabs()[0];
    const picker = container.querySelector('select.level-picker');
    const first = content().firstElementChild;

    show({ selected: idOf('CalculatorTest [test]') });

    expect(tabs()[0]).toBe(tab);
    expect(container.querySelector('select.level-picker')).toBe(picker);
    expect(content().firstElementChild).toBe(first);
  });

  it('shows the level the host sends in the picker', () => {
    show();
    show({ minLevel: 'debug' });

    expect(container.querySelector<HTMLSelectElement>('select.level-picker')?.value).toBe('debug');
  });

  it('gives a channel tab its icon and its tint for light and dark themes (criteria 40, 41)', () => {
    show({ selected: idOf('CalculatorTest [test]') });
    const icon = tabs().find((tab) => tab.textContent === 'Assert history')?.querySelector<HTMLElement>('.channel-icon');

    // assert-history: the token assert maps to the check icon; no hint, no ANSI colour, so the hue 301 of a real JVM.
    expect(icon?.classList.contains('codicon-check')).toBe(true);
    expect(icon?.style.getPropertyValue('--tint-light')).toBe('#8c3f8b');
    expect(icon?.style.getPropertyValue('--tint-dark')).toBe('#d169cf');
  });

  it('folds the internal stack trace of a failure in Output and unfolds it on a click, for good (criterion 42)', () => {
    show();
    const fold = (): HTMLElement | null => content().querySelector<HTMLElement>('.fold');
    expect(fold()?.textContent).toBe('[internal stacktrace 51 lines]');
    expect(content().textContent).not.toContain('#2 C:');

    fold()?.click();
    show();

    expect(fold()).toBeNull();
    expect(content().textContent).toContain('#2 C:');
  });

  it('posts openFile for a file reference clicked in Output or on a card (criterion 43)', () => {
    show();
    const link = [...content().querySelectorAll<HTMLElement>('a.file-link')].find(
      (each) => each.textContent === 'C:\\project\\tests\\CalculatorTest.php(22)',
    );
    link?.click();

    expect(posted).toContainEqual({ type: 'openFile', path: 'C:\\project\\tests\\CalculatorTest.php', line: 22 });
  });

  it('opens a new selection or tab at the top and keeps the scroll while they stay', () => {
    show({ selected: idOf('CalculatorTest [test]') });
    content().scrollTop = 50;
    show({ selected: idOf('CalculatorTest [test]') });
    expect(content().scrollTop).toBe(50);

    show({ selected: idOf('failsOnPurpose') });
    expect(content().scrollTop).toBe(0);

    content().scrollTop = 50;
    tabs().find((tab) => tab.textContent === 'All')?.click();
    expect(content().scrollTop).toBe(0);
  });
});
