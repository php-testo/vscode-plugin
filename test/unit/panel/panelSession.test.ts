import { beforeEach, describe, expect, it } from 'vitest';
import { PanelSession, type PanelSink } from '../../../src/panel/panelSession';
import type { HostMessage } from '../../../src/panel/protocol';

const STARTED = "##teamcity[testStarted name='a' locationHint='php_qn://C:/p/T.php::\\T::a' testType='test' nodeId='1' parentNodeId='0']";
const SECOND = "##teamcity[testStarted name='b' nodeId='2' parentNodeId='0']";

class FakeSink implements PanelSink {
  resolved = true;
  readonly posted: HostMessage[] = [];
  reveals = 0;
  opened: [string, string | undefined][] = [];
  files: [string, number][] = [];
  stored: string[] = [];

  storeLevel(level: string): void {
    this.stored.push(level);
  }

  post(message: HostMessage): void {
    this.posted.push(message);
  }

  reveal(): void {
    this.reveals++;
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

let sink: FakeSink;
let timer: FakeTimer;
let session: PanelSession;

beforeEach(() => {
  sink = new FakeSink();
  timer = new FakeTimer();
  session = new PanelSession(sink, timer.schedule, () => 0);
});

const states = (): Extract<HostMessage, { type: 'state' }>[] =>
  sink.posted.filter((message): message is Extract<HostMessage, { type: 'state' }> => message.type === 'state');

describe('PanelSession', () => {
  it('posts a cleared state with a new run number and released filter at once when a run starts', () => {
    session.receive({ type: 'filter', status: 'failed' });
    session.receive({ type: 'select', nodeId: '0:1' });
    session.runStarted(['C:/p']);

    expect(states().at(-1)).toMatchObject({ run: 1, view: { filter: null, selected: null }, state: { root: { children: [] } } });
  });

  it('reveals the view once, at the first started test of a run', () => {
    session.runStarted(['C:/p']);
    session.processStarted(0, 'C:/p');
    expect(sink.reveals).toBe(0);

    session.stdout(0, STARTED);
    session.stdout(0, SECOND);
    expect(sink.reveals).toBe(1);

    session.runStarted(['C:/p']);
    session.processStarted(0, 'C:/p');
    session.stdout(0, STARTED);
    expect(sink.reveals).toBe(2);
  });

  it('does not reveal a view that was never resolved', () => {
    sink.resolved = false;
    session.runStarted(['C:/p']);
    session.processStarted(0, 'C:/p');
    session.stdout(0, STARTED);

    expect(sink.reveals).toBe(0);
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
    sink.posted.length = 0;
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

  it('opens the location hint and the test type of the node the webview names', () => {
    session.runStarted(['C:/p']);
    session.processStarted(0, 'C:/p');
    session.stdout(0, STARTED);
    session.receive({ type: 'open', nodeId: '0:1' });
    session.receive({ type: 'open', nodeId: 'unknown' });

    expect(sink.opened).toEqual([['php_qn://C:/p/T.php::\\T::a', 'test']]);
  });

  it('opens the file reference the webview names (criterion 43)', () => {
    session.receive({ type: 'openFile', path: 'C:\\p\\T.php', line: 22 });

    expect(sink.files).toEqual([['C:\\p\\T.php', 22]]);
  });

  it('starts at the level the setting holds and keeps it across runs', () => {
    session.setMinLevel('warning');
    session.runStarted(['C:/p']);

    expect(states().at(-1)?.view.minLevel).toBe('warning');
    expect(sink.stored).toEqual([]);
  });

  it('stores a level the user picks in the setting and posts it at once (criterion 36)', () => {
    session.receive({ type: 'setLevel', level: 'debug' });

    expect(sink.stored).toEqual(['debug']);
    expect(states().at(-1)?.view.minLevel).toBe('debug');
  });

  it('passes Expand All and Collapse All on to the webview', () => {
    session.expandAll();
    session.collapseAll();

    expect(sink.posted).toEqual([{ type: 'expand' }, { type: 'collapse' }]);
  });
});
