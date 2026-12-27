// @vitest-environment testo-happy-dom
import { readFileSync } from 'node:fs';
import * as path from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import { createPanel, type Panel } from '../../../../media/panel/panel';
import { RunModel, type PanelState } from '../../../../src/panel/model/runModel';
import type { WebviewMessage } from '../../../../src/panel/protocol';

const lines = readFileSync(path.join(__dirname, '../../../fixtures/teamcity/fail.txt'), 'utf8').split(/\r?\n/);

/** fail.txt run to its end, or cut after [cut] lines with the run still going. */
function stateOf(cut?: number): PanelState {
  const model = new RunModel(() => 0);
  model.runStarted(['C:/project']);
  model.processStarted(0, 'C:/project');
  for (const line of lines.slice(0, cut)) {
    model.stdout(0, line);
  }
  if (cut === undefined) {
    model.processExited(0, 1);
    model.runEnded(false);
  }
  return model.state();
}

let container: HTMLElement;
let posted: WebviewMessage[];
let panel: Panel;

function show(state: PanelState, run = 1, runnable: readonly string[] = []): void {
  panel.receive({ type: 'state', run, state, view: { filter: null, selected: null, minLevel: 'info' }, runnable });
}

const rows = (): HTMLElement[] => [...container.querySelectorAll<HTMLElement>('[role="treeitem"]')];
const rowNamed = (name: string): HTMLElement | undefined =>
  rows().find((row) => row.querySelector('.label')?.textContent === name);
const labels = (): string[] => rows().map((row) => row.querySelector('.label')?.textContent ?? '');

beforeEach(() => {
  document.body.innerHTML = '<div id="panel"></div>';
  container = document.getElementById('panel') as HTMLElement;
  posted = [];
  panel = createPanel(container, (message) => posted.push(message));
});

describe('panel page', () => {
  it('says it is ready', () => {
    expect(posted).toEqual([{ type: 'ready' }]);
  });

  it('shows the counters as buttons; a click filters the tree and posts filter', () => {
    show(stateOf());
    const failed = [...container.querySelectorAll<HTMLButtonElement>('button.counter')].find((button) =>
      button.textContent.includes('failed'),
    );
    expect(failed?.getAttribute('aria-pressed')).toBe('false');

    failed?.click();

    expect(posted).toContainEqual({ type: 'filter', status: 'failed' });
    expect(container.querySelector('button.counter[aria-pressed="true"]')?.textContent).toBe('1 failed');
    expect(labels()).toEqual(['Test Results', 'Unit', 'CalculatorTest [test]', 'failsOnPurpose']);
  });

  it('shows the whole tree again on a click of the pressed counter or of the total', () => {
    show(stateOf());
    const counter = (): HTMLButtonElement | undefined =>
      [...container.querySelectorAll<HTMLButtonElement>('button.counter')].find((b) => b.textContent.includes('failed'));
    counter()?.click();
    counter()?.click();
    expect(posted.at(-1)).toEqual({ type: 'filter', status: null });
    expect(labels()).toHaveLength(13);

    counter()?.click();
    container.querySelector<HTMLButtonElement>('button.total')?.click();
    expect(posted.at(-1)).toEqual({ type: 'filter', status: null });
    expect(labels()).toHaveLength(13);
  });

  it('gives each node the icon of its status, the root the verdict, and a running node the spinner', () => {
    show(stateOf());
    expect(rowNamed('adds')?.querySelector('.status-icon')?.classList.contains('status-passed')).toBe(true);
    expect(rowNamed('failsOnPurpose')?.querySelector('.status-failed')).not.toBeNull();
    expect(rowNamed('Test Results')?.querySelector('.status-failure')).not.toBeNull();

    // Cut right after `adds` starts: it runs, and so does the run.
    const cut = lines.findIndex((line) => line.includes("testStarted name='adds'")) + 1;
    show(stateOf(cut), 2);
    expect(rowNamed('adds')?.querySelector('.codicon-loading.codicon-modifier-spin')).not.toBeNull();
    expect(rowNamed('Test Results')?.querySelector('.codicon-loading')).not.toBeNull();
  });

  it('shows a finished node duration and its description as a tooltip', () => {
    const state = stateOf();
    const adds = Object.values(state.nodes).find((node) => node.name === 'adds');
    const withDescription = { ...state, nodes: { ...state.nodes, [adds?.id ?? '']: { ...adds, description: 'Adds' } } };
    show(withDescription as PanelState);

    expect(rowNamed('adds')?.querySelector('.duration')?.textContent).toBe('107 ms');
    expect(rowNamed('adds')?.title).toBe('Adds');
  });

  it('gives each row the context of its menu: the node, whether it reruns, and no browser entries (S12 11, 14)', () => {
    const state = stateOf();
    const [first, second] = Object.values(state.nodes);
    expect(first).toBeDefined();
    expect(second).toBeDefined();
    show(state, 1, [first?.id ?? '']);
    const contextOf = (row: HTMLElement | undefined): unknown => JSON.parse(row?.dataset['vscodeContext'] ?? 'null');

    expect(contextOf(rowNamed(first?.name ?? ''))).toEqual({
      webviewSection: 'node',
      nodeId: first?.id,
      testoNodeRunnable: true,
      preventDefaultContextMenuItems: true,
    });
    expect(contextOf(rowNamed(second?.name ?? ''))).toMatchObject({ nodeId: second?.id, testoNodeRunnable: false });
    expect(contextOf(rowNamed('Test Results'))).toMatchObject({ nodeId: 'root', testoNodeRunnable: false });
  });

  it('posts open with the node id on a double-click and on Enter', () => {
    show(stateOf());
    rowNamed('adds')?.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    const id = posted.at(-1);
    expect(id).toMatchObject({ type: 'open' });

    rowNamed('adds')?.click();
    container.querySelector('[role="tree"]')?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    expect(posted.at(-1)).toEqual(id);
  });

  it('moves the selection with the arrow keys and carries the tree roles', () => {
    show(stateOf());
    const tree = container.querySelector('[role="tree"]');
    rowNamed('Test Results')?.click();
    tree?.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));

    expect(container.querySelector('[aria-selected="true"] .label')?.textContent).toBe('Unit');
    expect(posted.at(-1)).toMatchObject({ type: 'select' });
    expect(rowNamed('Unit')?.getAttribute('aria-expanded')).toBe('true');

    tree?.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }));
    expect(rowNamed('Unit')?.getAttribute('aria-expanded')).toBe('false');
    expect(labels()).toEqual(['Test Results', 'Unit', 'Sources', 'math.php [inline]', 'sum', 'Dataset #0 [0]', 'Dataset #1 [1]']);
  });

  it('collapses everything but the root children with nothing selected, and expands it all back', () => {
    show(stateOf());
    panel.receive({ type: 'collapse' });
    expect(labels()).toEqual(['Test Results', 'Unit', 'Sources']);

    panel.receive({ type: 'expand' });
    expect(labels()).toHaveLength(13);
  });

  it('collapses and expands only the selected subtree', () => {
    show(stateOf());
    rowNamed('Sources')?.click();
    panel.receive({ type: 'collapse' });

    expect(labels()).toEqual(['Test Results', 'Unit', 'CalculatorTest [test]', 'adds', 'failsOnPurpose', 'skipped', 'functions.php [test]', 'standaloneFunction', 'Sources']);
  });

  it('shows the ring while the run goes on and the totals text', () => {
    const cut = lines.findIndex((line) => line.includes("testStarted name='failsOnPurpose'")) + 1;
    show(stateOf(cut));

    expect(container.querySelector('svg.ring')).not.toBeNull();
    expect(container.querySelector('button.total')?.textContent).toBe('1/4 total');
  });

  it('keeps the rows, counters and time that did not change when the next state arrives', () => {
    const before = lines.findIndex((line) => line.includes("testStarted name='standaloneFunction'"));
    show(stateOf(before));
    const adds = rowNamed('adds');
    const time = container.querySelector('.time');
    const total = container.querySelector('button.total');

    show(stateOf(before));
    expect(container.querySelector('.time')).toBe(time);
    expect(container.querySelector('button.total')).toBe(total);

    show(stateOf(before + 3));
    expect(rowNamed('adds')).toBe(adds);
    expect(adds?.isConnected).toBe(true);
    expect(rowNamed('standaloneFunction')?.querySelector('.status-passed')).not.toBeNull();
  });

  it('lands a click on a row that a post arrived under', () => {
    show(stateOf());
    const adds = rowNamed('adds');
    show(stateOf());
    expect(rowNamed('adds')).toBe(adds);

    adds?.click();

    expect(posted.at(-1)).toMatchObject({ type: 'select' });
    expect(rowNamed('adds')?.getAttribute('aria-selected')).toBe('true');
  });

  it('marks «Test Results» when the host selects the root, as a run starts (S22 4)', () => {
    panel.receive({ type: 'state', run: 1, state: stateOf(), view: { filter: null, selected: 'root', minLevel: 'info' }, runnable: [] });

    expect(container.querySelector('[aria-selected="true"] .label')?.textContent).toBe('Test Results');
  });
});

describe('panel page in the sidebar Tests view (S12 criteria 2–4, 10)', () => {
  const buttons = (): HTMLButtonElement[] => [...container.querySelectorAll<HTMLButtonElement>('.toolbar button')];

  beforeEach(() => {
    posted = [];
    panel = createPanel(container, (message) => posted.push(message), 'tests');
  });

  it('opens with one toolbar row of icon buttons with tooltips, in order: two of them split buttons (S13 criteria 4, 7)', () => {
    expect(buttons().map((button) => button.title)).toEqual([
      'Run All Tests',
      'More ways to run all tests',
      'Rerun',
      'More ways to rerun',
      'Rerun Failed Tests',
      'Stop',
      'Refresh Tests',
      'Show Test Explorer',
    ]);
    expect(buttons().every((button) => button.querySelector('.codicon') !== null)).toBe(true);
    expect(container.firstElementChild?.classList.contains('toolbar')).toBe(true);
  });

  it('posts the command of a pressed button', () => {
    buttons()[0]?.click();
    buttons()[6]?.click();

    expect(posted).toContainEqual({ type: 'command', command: 'testo.runAll.run' });
    expect(posted).toContainEqual({ type: 'command', command: 'testo.refresh' });
  });

  it('disables Rerun, Rerun Failed and Stop until the host enables them', () => {
    const [, , rerun, rerunMore, rerunFailed, stop] = buttons();
    const disabled = (): (boolean | undefined)[] => [rerun?.disabled, rerunMore?.disabled, rerunFailed?.disabled, stop?.disabled];
    expect(disabled()).toEqual([true, true, true, true]);

    panel.receive({ type: 'toolbar', toolbar: { stop: true, rerunFailed: false, rerun: false } });
    expect(disabled()).toEqual([true, true, true, false]);

    panel.receive({ type: 'toolbar', toolbar: { stop: false, rerunFailed: true, rerun: true } });
    expect(disabled()).toEqual([false, false, false, true]);
  });

  it('says «No Testo run yet.» under the toolbar while there is no run, and shows the run once there is one', () => {
    show(new RunModel(() => 0).state(), 0);
    expect(container.querySelector('.empty')?.textContent).toBe('No Testo run yet.');
    expect(buttons()).toHaveLength(8);

    show(stateOf());
    expect(container.querySelector('.empty')).toBeNull();
    expect(labels()).toContain('failsOnPurpose');
    expect(container.querySelector('button.counter')).not.toBeNull();
  });

  it('shows no output tabs or cards', () => {
    show(stateOf());

    expect(container.querySelector('.output')).toBeNull();
  });
});

describe('panel page in the bottom output view (S12 criterion 17)', () => {
  beforeEach(() => {
    posted = [];
    panel = createPanel(container, (message) => posted.push(message), 'output');
  });

  it('shows the output only: no toolbar, summary row or tree', () => {
    show(stateOf());

    expect(container.querySelector('.output')).not.toBeNull();
    expect(container.querySelector('.toolbar')).toBeNull();
    expect(container.querySelector('.summary')).toBeNull();
    expect(rows()).toEqual([]);
  });
});
