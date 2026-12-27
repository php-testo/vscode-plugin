import { beforeEach, describe, expect, it } from 'vitest';
import { PanelSession, type PanelHost, type PanelSink } from '../../../src/panel/panelSession';
import type { PanelNode } from '../../../src/panel/model/runModel';
import type { HostMessage } from '../../../src/panel/protocol';

const STARTED = "##teamcity[testStarted name='a' locationHint='php_qn://C:/p/T.php::\\T::a' testType='test' nodeId='1' parentNodeId='0']";
const SECOND = "##teamcity[testStarted name='b' nodeId='2' parentNodeId='0']";

class FakeView implements PanelSink {
  resolved = true;
  readonly posted: HostMessage[] = [];
  reveals = 0;
  readonly descriptions: string[] = [];

  post(message: HostMessage): void {
    this.posted.push(message);
  }

  reveal(): void {
    this.reveals++;
  }

  describe(text: string): void {
    this.descriptions.push(text);
  }
}

class FakeHost implements PanelHost {
  opened: [string, string | undefined][] = [];
  files: [string, number][] = [];
  stored: string[] = [];
  reports: [string, string][] = [];
  commands: string[] = [];
  /** The hints with an item, and its id. */
  items = new Map([['php_qn://C:/p/T.php::\\T::a', 'item-a']]);

  itemOf(node: PanelNode): string | undefined {
    return node.locationHint === undefined ? undefined : this.items.get(node.locationHint);
  }

  command(command: string): void {
    this.commands.push(command);
  }

  report(path: string, action: string): void {
    this.reports.push([path, action]);
  }

  storeLevel(level: string): void {
    this.stored.push(level);
  }

  open(locationHint: string, testType: string | undefined): void {
    this.opened.push([locationHint, testType]);
  }

  openFile(path: string, line: number): void {
    this.files.push([path, line]);
  }
}

/** A timer the test fires by hand. */
class FakeTimer {
  private pending: (() => void) | undefined;
  delays: number[] = [];

  readonly schedule = (task: () => void, delay: number): void => {
    this.pending = task;
    this.delays.push(delay);
  };

  fire(): void {
    const task = this.pending;
    this.pending = undefined;
    task?.();
  }
}

let host: FakeHost;
let tests: FakeView;
let output: FakeView;
let timer: FakeTimer;
let session: PanelSession;

beforeEach(() => {
  host = new FakeHost();
  tests = new FakeView();
  output = new FakeView();
  timer = new FakeTimer();
  session = new PanelSession(host, { tests, output }, timer.schedule, () => 0);
});

const statesOf = (view: FakeView): Extract<HostMessage, { type: 'state' }>[] =>
  view.posted.filter((message): message is Extract<HostMessage, { type: 'state' }> => message.type === 'state');
const states = (): Extract<HostMessage, { type: 'state' }>[] => statesOf(tests);

describe('PanelSession', () => {
  it('posts a cleared state with a new run number, released filter and the root selected at once when a run starts (S22 4)', () => {
    session.receive({ type: 'filter', status: 'failed' });
    session.receive({ type: 'select', nodeId: '0:1' });
    session.runStarted(['C:/p']);

    expect(states().at(-1)).toMatchObject({ run: 1, view: { filter: null, selected: 'root' }, state: { root: { children: [] } } });
    expect(statesOf(output).at(-1)?.view.selected).toBe('root');
    expect(output.descriptions.at(-1)).toBe('whole run');
  });

  it('selects the root when a replay starts too (S22 4)', () => {
    session.setReplay(true);
    session.receive({ type: 'select', nodeId: '0:1' });
    session.runStarted(['C:/p']);

    expect(states().at(-1)?.view.selected).toBe('root');
  });

  it('keeps a node the user selects while the run streams, until the next run starts (S22 5)', () => {
    session.runStarted(['C:/p']);
    session.processStarted(0, 'C:/p');
    session.stdout(0, STARTED);
    session.receive({ type: 'select', nodeId: '0:1' }, 'tests');
    session.stdout(0, SECOND);
    timer.fire();
    session.runEnded(false);
    expect(statesOf(output).at(-1)?.view.selected).toBe('0:1');

    session.runStarted(['C:/p']);
    expect(statesOf(output).at(-1)?.view.selected).toBe('root');
  });

  it('reveals both views once when a live run starts, resolved or not, and not again at its tests (S22 1, 2)', () => {
    tests.resolved = false;
    output.resolved = false;
    session.runStarted(['C:/p']);
    expect(tests.reveals).toBe(1);
    expect(output.reveals).toBe(1);

    session.processStarted(0, 'C:/p');
    session.stdout(0, STARTED);
    session.stdout(0, SECOND);
    expect(tests.reveals).toBe(1);
    expect(output.reveals).toBe(1);

    session.runStarted(['C:/p']);
    expect(tests.reveals).toBe(2);
    expect(output.reveals).toBe(2);
  });

  it('reveals no view when a replay starts, and the output view once at its first test (S22 6)', () => {
    session.setReplay(true);
    session.runStarted(['C:/p']);
    session.processStarted(0, 'C:/p');
    expect(tests.reveals).toBe(0);
    expect(output.reveals).toBe(0);

    session.stdout(0, STARTED);
    session.stdout(0, SECOND);
    expect(output.reveals).toBe(1);
    expect(tests.reveals).toBe(0);

    session.runStarted(['C:/p']);
    session.processStarted(0, 'C:/p');
    session.stdout(0, STARTED);
    expect(output.reveals).toBe(2);
  });

  it('does not reveal a view that was never resolved at a replay\'s first test (S22 6)', () => {
    output.resolved = false;
    session.setReplay(true);
    session.runStarted(['C:/p']);
    session.processStarted(0, 'C:/p');
    session.stdout(0, STARTED);

    expect(output.reveals).toBe(0);
  });

  it('batches the updates of a run into one post per 100 ms', () => {
    session.runStarted(['C:/p']);
    const before = states().length;
    session.processStarted(0, 'C:/p');
    session.stdout(0, STARTED);
    session.stdout(0, SECOND);

    expect(states()).toHaveLength(before);
    expect(timer.delays).toEqual([100]);
    timer.fire();
    expect(states()).toHaveLength(before + 1);
    expect(Object.keys(states().at(-1)?.state.nodes ?? {})).toEqual(['0:1', '0:2']);
  });

  it('posts at once when the run ends', () => {
    session.runStarted(['C:/p']);
    session.processStarted(0, 'C:/p');
    session.processExited(0, 0);
    session.runEnded(false);

    expect(states().at(-1)?.state.verdict).toBe('success');
  });

  it('sends the whole state when the webview is ready', () => {
    session.runStarted(['C:/p']);
    tests.posted.length = 0;
    session.receive({ type: 'ready' });

    expect(states()).toHaveLength(1);
  });

  it('keeps the filter and the selection for the next state it posts', () => {
    session.runStarted(['C:/p']);
    session.receive({ type: 'filter', status: 'passed' });
    session.receive({ type: 'select', nodeId: '0:1' });
    session.receive({ type: 'ready' });

    expect(states().at(-1)?.view).toEqual({ filter: 'passed', selected: '0:1', minLevel: 'info' });
  });

  it('selects a node the host names and posts it at once (S7 criterion 26)', () => {
    session.runStarted(['C:/p']);
    session.select('0:1');

    expect(states().at(-1)?.view.selected).toBe('0:1');
  });

  it('opens the location hint and the test type of the node the webview names', () => {
    session.runStarted(['C:/p']);
    session.processStarted(0, 'C:/p');
    session.stdout(0, STARTED);
    session.receive({ type: 'open', nodeId: '0:1' });
    session.receive({ type: 'open', nodeId: 'unknown' });

    expect(host.opened).toEqual([['php_qn://C:/p/T.php::\\T::a', 'test']]);
  });

  it('opens the file reference the webview names (criterion 43)', () => {
    session.receive({ type: 'openFile', path: 'C:\\p\\T.php', line: 22 });

    expect(host.files).toEqual([['C:\\p\\T.php', 22]]);
  });

  it('starts at the level the setting holds and keeps it across runs', () => {
    session.setMinLevel('warning');
    session.runStarted(['C:/p']);

    expect(states().at(-1)?.view.minLevel).toBe('warning');
    expect(host.stored).toEqual([]);
  });

  it('stores a level the user picks in the setting and posts it at once (criterion 36)', () => {
    session.receive({ type: 'setLevel', level: 'debug' });

    expect(host.stored).toEqual(['debug']);
    expect(states().at(-1)?.view.minLevel).toBe('debug');
  });

  it('passes Expand All and Collapse All on to the webview', () => {
    session.expandAll();
    session.collapseAll();

    expect(tests.posted).toEqual([{ type: 'expand' }, { type: 'collapse' }]);
    expect(output.posted).toEqual([]);
  });
});

describe('PanelSession: the Tests view and the output view (S12 criteria 5–8, 18)', () => {
  const started = (): void => {
    session.runStarted(['C:/p']);
    session.processStarted(0, 'C:/p');
    session.stdout(0, STARTED);
    timer.fire();
  };

  it('posts one state to both views', () => {
    session.runStarted(['C:/p']);

    expect(statesOf(output).at(-1)).toEqual(statesOf(tests).at(-1));
  });

  it('shows a node selected in either view in both, at once (5)', () => {
    started();
    session.receive({ type: 'select', nodeId: '0:1' });

    expect(statesOf(tests).at(-1)?.view.selected).toBe('0:1');
    expect(statesOf(output).at(-1)?.view.selected).toBe('0:1');
  });

  it('filters both views by a counter, and a second press clears both (6)', () => {
    started();
    session.receive({ type: 'filter', status: 'failed' });
    expect(statesOf(output).at(-1)?.view.filter).toBe('failed');
    expect(statesOf(tests).at(-1)?.view.filter).toBe('failed');

    session.receive({ type: 'filter', status: null });
    expect(statesOf(output).at(-1)?.view.filter).toBeNull();
    expect(statesOf(tests).at(-1)?.view.filter).toBeNull();
  });

  it('does not echo a selection or a filter to the view that sent it, which shows it already', () => {
    started();
    const sent = statesOf(tests).length;
    session.receive({ type: 'select', nodeId: '0:1' }, 'tests');
    session.receive({ type: 'filter', status: 'failed' }, 'tests');

    expect(statesOf(tests)).toHaveLength(sent);
    expect(statesOf(output).at(-1)?.view).toMatchObject({ selected: '0:1', filter: 'failed' });

    session.runEnded(false);
    expect(statesOf(tests).at(-1)?.view).toMatchObject({ selected: '0:1', filter: 'failed' });
  });

  it('does not reveal the output view for a plain selection (7)', () => {
    started();
    const before = output.reveals;
    session.receive({ type: 'select', nodeId: '0:1' });
    session.select('0:1');

    expect(output.reveals).toBe(before);
  });

  it('tells the views which nodes map to a Test Explorer item, and names the item of one (11, 14)', () => {
    started();
    session.stdout(0, SECOND);
    session.runEnded(false);

    expect(statesOf(tests).at(-1)?.runnable).toEqual(['0:1']);
    expect(session.itemOfNode('0:1')).toBe('item-a');
    expect(session.itemOfNode('0:2')).toBeUndefined();

    session.runStarted(['C:/p']);
    expect(statesOf(tests).at(-1)?.runnable).toEqual([]);
  });

  it('drops the run entries of a node whose Test Explorer item went away, at the next batch (14)', () => {
    started();
    session.runEnded(false);
    expect(statesOf(tests).at(-1)?.runnable).toEqual(['0:1']);

    host.items.clear();
    session.itemsChanged();
    timer.fire();

    expect(statesOf(tests).at(-1)?.runnable).toEqual([]);
    expect(session.itemOfNode('0:1')).toBeUndefined();
  });

  it('selects the node and reveals the output view on Show Output, resolved or not (7)', () => {
    started();
    output.resolved = false;
    const before = output.reveals;
    session.showOutput('0:1');

    expect(output.reveals).toBe(before + 1);
    expect(statesOf(tests).at(-1)?.view.selected).toBe('0:1');
  });

  it('reveals only the output view when the first test of a replay starts (8; S22 6)', () => {
    session.setReplay(true);
    started();

    expect(output.reveals).toBe(1);
    expect(tests.reveals).toBe(0);
  });

  it('posts the toolbar state to the Tests view after each state, a replay disabling it (criteria 2, 3)', () => {
    started();
    expect(tests.posted.at(-1)).toEqual({ type: 'toolbar', toolbar: { stop: true, rerunFailed: false, rerun: false } });
    expect(output.posted.some((message) => message.type === 'toolbar')).toBe(false);

    session.setReplay(true);
    expect(tests.posted.at(-1)).toEqual({ type: 'toolbar', toolbar: { stop: false, rerunFailed: false, rerun: false } });
  });

  it('hands a toolbar button to the host as its command', () => {
    session.receive({ type: 'command', command: 'testing.cancelRun' });

    expect(host.commands).toEqual(['testing.cancelRun']);
  });

  it("describes the output view by the selected node's name, else «whole run» (18)", () => {
    started();
    expect(output.descriptions.at(-1)).toBe('whole run');

    session.receive({ type: 'select', nodeId: '0:1' });
    expect(output.descriptions.at(-1)).toBe('a');

    session.receive({ type: 'select', nodeId: null });
    expect(output.descriptions.at(-1)).toBe('whole run');
    expect(tests.descriptions).toEqual([]);
  });
});

describe('PanelSession: report buttons (S5 criteria 15–19)', () => {
  const BUTTON = {
    path: '/r/report.html',
    label: 'HTML report',
    look: 'waiting',
    tooltip: 'Waiting for the test run to finish',
    menu: [{ action: 'tab', label: 'Open in VS Code', enabled: true }],
  } as const;

  it('posts the report buttons of the run in its state, and clears them when the next run starts', () => {
    session.runStarted(['C:/p']);
    session.reports([BUTTON]);
    timer.fire();

    expect(states().at(-1)?.state.reports).toEqual([BUTTON]);

    session.runStarted(['C:/p']);
    expect(states().at(-1)?.state.reports).toEqual([]);
  });

  it('hands a click on a button or its menu to the extension', () => {
    session.receive({ type: 'report', path: '/r/report.html', action: 'press' });
    session.receive({ type: 'report', path: '/r/report.html', action: 'copy' });

    expect(host.reports).toEqual([
      ['/r/report.html', 'press'],
      ['/r/report.html', 'copy'],
    ]);
  });
});
