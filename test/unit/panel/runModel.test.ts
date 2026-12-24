import { readFileSync } from 'node:fs';
import * as path from 'node:path';
import { describe, expect, it } from 'vitest';
import { RunModel, type PanelState } from '../../../src/panel/model/runModel';
import { worstStatus } from '../../../src/panel/model/status';

const FIXTURES = path.join(__dirname, '../../fixtures/teamcity');

function fixture(name: string): string[] {
  return readFileSync(path.join(FIXTURES, name), 'utf8').split(/\r?\n/);
}

/** A run of one process, fed the whole fixture. */
function runOf(name: string): RunModel {
  const model = new RunModel();
  for (const line of fixture(name)) {
    model.stdout(0, line);
  }
  return model;
}

describe('RunModel tree', () => {
  it('hangs each top-level suite of the process under the root', () => {
    const state = runOf('fail.txt').state();

    expect(state.root.children.map((id) => state.nodes[id]?.name)).toEqual(['Unit', 'Sources']);
  });

  it('stops reading the service messages of a process after a node message without a node id (criterion 39)', () => {
    const model = new RunModel();
    model.runStarted(['C:/project']);
    model.processStarted(0, 'C:/project');
    model.processStarted(1, 'C:/project');
    model.stdout(0, "##teamcity[testStdOut name='t' out='hello']");
    model.stdout(0, "##teamcity[testStarted name='old' nodeId='1' parentNodeId='0']");
    model.stdout(1, "##teamcity[testStarted name='new' nodeId='1' parentNodeId='0']");
    const state = model.state();

    expect(Object.values(state.nodes).map((node) => node.name)).toEqual(['new']);
  });

  it('places a node under its parentNodeId', () => {
    const state = runOf('fail.txt').state();
    const unit = state.nodes[state.root.children[0] ?? ''];
    const calculator = state.nodes[unit?.children[0] ?? ''];

    expect(calculator?.name).toBe('CalculatorTest [test]');
    expect(calculator?.children.map((id) => state.nodes[id]?.name)).toEqual(['adds', 'failsOnPurpose', 'skipped']);
  });

  it('gives each test its Testo status and each group its testSuiteFinished status', () => {
    const state = runOf('fail.txt').state();
    const byName = (name: string) => Object.values(state.nodes).find((node) => node.name === name);

    expect(byName('adds')?.status).toBe('passed');
    expect(byName('failsOnPurpose')?.status).toBe('failed');
    expect(byName('skipped')?.status).toBe('skipped');
    expect(byName('Unit')?.status).toBe('failed');
    expect(byName('Sources')?.status).toBe('passed');
  });
});

describe('RunModel summary', () => {
  it('counts the tests by status in the Testo order, leaving out empty statuses', () => {
    expect(runOf('fail.txt').state().counters).toEqual([
      { status: 'passed', count: 4 },
      { status: 'failed', count: 1 },
      { status: 'skipped', count: 1 },
    ]);
  });

  it('reads the status of a Testo that sends none from the kind of message, as the README says 0.10.39 works', () => {
    // fail.txt with every status attribute removed: failsOnPurpose has testFailed, skipped has testIgnored.
    const lines = fixture('fail.txt').map((line) => line.replace(/ status='[a-z]+'/, ''));
    const state = run({ lines, exitCode: 1 }).state();

    expect(state.counters).toEqual([
      { status: 'passed', count: 4 },
      { status: 'failed', count: 1 },
      { status: 'skipped', count: 1 },
    ]);
  });

  it('closes a group of a Testo that sends no status with the worst status of its children, before the run ends', () => {
    const model = new RunModel();
    for (const line of fixture('fail.txt')) {
      model.stdout(0, line.replace(/ status='[a-z]+'/, ''));
    }
    const state = model.state();
    const statusOf = (name: string): string | undefined => Object.values(state.nodes).find((node) => node.name === name)?.status;

    // The statuses Testo sends for these groups in fail.txt.
    expect(['CalculatorTest [test]', 'Unit', 'Sources'].map(statusOf)).toEqual(['failed', 'failed', 'passed']);
  });

  it('takes the total as the largest of the summed testCount, the started and the finished tests', () => {
    // fail.txt: testCount 4 and 1, six testStarted, six testFinished.
    expect(runOf('fail.txt').state().progress).toEqual({ finished: 6, total: 6 });
  });
});

/** fail.txt cut after failsOnPurpose starts: what a process killed in mid-test leaves. */
function stoppedLines(): string[] {
  const lines = fixture('fail.txt');
  const cut = lines.findIndex((line) => line.includes("testStarted name='failsOnPurpose'"));
  return lines.slice(0, cut + 1);
}

/** fail.txt cut before failsOnPurpose starts: only `adds` ran, and it passed. */
function passedLines(): string[] {
  const lines = fixture('fail.txt');
  return lines.slice(0, lines.findIndex((line) => line.includes("testStarted name='failsOnPurpose'")));
}

interface RunSpec {
  readonly lines?: readonly string[];
  readonly exitCode?: number | null;
  readonly stopped?: boolean;
  readonly spawnFails?: boolean;
  readonly notFound?: boolean;
}

/** A whole run of one folder: its process (unless Testo is not found) and its end. */
function run(spec: RunSpec): RunModel {
  const model = new RunModel();
  model.runStarted(['C:/project']);
  if (spec.notFound === true) {
    model.notice('C:/project', 'Testo is not found at C:/project/vendor/bin/testo.', true);
  } else {
    model.processStarted(0, 'C:/project');
    if (spec.spawnFails === true) {
      model.processFailed(0, 'Could not start php: spawn php ENOENT.');
    }
    for (const line of spec.lines ?? []) {
      model.stdout(0, line);
    }
    model.processExited(0, spec.exitCode === undefined ? 0 : spec.exitCode);
  }
  model.runEnded(spec.stopped ?? false);
  return model;
}

describe('RunModel run lifecycle', () => {
  it('clears the previous run when a run starts', () => {
    const model = runOf('fail.txt');
    model.runStarted(['C:/project']);

    const state = model.state();
    expect(state.root.children).toEqual([]);
    expect(state.counters).toEqual([]);
    expect(state.verdict).toBeUndefined();
  });

  it('has no verdict while the run goes on', () => {
    const model = new RunModel();
    model.runStarted(['C:/project']);
    model.processStarted(0, 'C:/project');

    expect(model.state().verdict).toBeUndefined();
  });

  it.each<[string, RunSpec, string]>([
    ['stopped with a failed test', { lines: fixture('fail.txt'), stopped: true, exitCode: null }, 'failureCancelled'],
    ['stopped with no failure', { lines: stoppedLines(), stopped: true, exitCode: null }, 'successCancelled'],
    ['Testo not found', { notFound: true }, 'failure'],
    ['a failed spawn', { spawnFails: true, exitCode: null }, 'failure'],
    ['a non-zero exit code over passing tests', { lines: stoppedLines(), exitCode: 255 }, 'failure'],
    ['exit code 0 over a failed test', { lines: fixture('fail.txt'), exitCode: 0 }, 'success'],
    ['no exit code and a failed test', { lines: fixture('fail.txt'), exitCode: null }, 'failure'],
    ['no exit code and an unfinished test, which becomes aborted', { lines: stoppedLines(), exitCode: null }, 'failure'],
    ['no exit code and no failure', { lines: passedLines(), exitCode: null }, 'success'],
  ])('gives the verdict of the first row that applies: %s', (_name, spec, verdict) => {
    expect(run(spec).state().verdict).toBe(verdict);
  });

  it('fails a run in which no process ran', () => {
    const model = new RunModel();
    model.runStarted(['C:/project']);
    model.runEnded(false);

    expect(model.state().verdict).toBe('failure');
  });

  it('keeps the text of a failed spawn and of a folder that could not run, for the Output tab', () => {
    expect(run({ spawnFails: true, exitCode: null }).state().runErrors).toEqual(['Could not start php: spawn php ENOENT.']);
    expect(run({ notFound: true }).state().runErrors).toEqual(['Testo is not found at C:/project/vendor/bin/testo.']);
  });

  it('marks every unfinished test of a stopped run cancelled and counts it', () => {
    const state = run({ lines: stoppedLines(), stopped: true, exitCode: null }).state();
    const failsOnPurpose = Object.values(state.nodes).find((node) => node.name === 'failsOnPurpose');

    expect(failsOnPurpose?.status).toBe('cancelled');
    expect(state.counters).toEqual([
      { status: 'passed', count: 1 },
      { status: 'cancelled', count: 1 },
    ]);
  });

  it('leaves no group of a stopped run running: an open group takes its worst child status', () => {
    // Stopped in failsOnPurpose: Unit and CalculatorTest never get testSuiteFinished; adds passed.
    const state = run({ lines: stoppedLines(), stopped: true, exitCode: null }).state();
    const statusOf = (name: string): string | undefined => Object.values(state.nodes).find((node) => node.name === name)?.status;

    expect(statusOf('CalculatorTest [test]')).toBe('cancelled');
    expect(statusOf('Unit')).toBe('cancelled');
    expect(Object.values(state.nodes).filter((node) => node.status === undefined)).toEqual([]);
  });

  it('marks every unfinished test of a run that ended without a stop aborted, and leaves nothing running', () => {
    // A process killed in mid-test, a PHP fatal error or exit() in a test: the run ends with tests still open.
    const state = run({ lines: stoppedLines(), exitCode: 255 }).state();
    const failsOnPurpose = Object.values(state.nodes).find((node) => node.name === 'failsOnPurpose');

    expect(failsOnPurpose?.status).toBe('aborted');
    expect(state.counters).toEqual([
      { status: 'passed', count: 1 },
      { status: 'aborted', count: 1 },
    ]);
    expect(Object.values(state.nodes).filter((node) => node.status === undefined)).toEqual([]);
  });

  it('marks a group of a stopped run that started no test yet cancelled', () => {
    const lines = fixture('fail.txt');
    const cut = lines.findIndex((line) => line.includes("testSuiteStarted name='CalculatorTest"));
    const state = run({ lines: lines.slice(0, cut + 1), stopped: true, exitCode: null }).state();

    expect(Object.values(state.nodes).map((node) => [node.name, node.status])).toEqual([
      ['Unit', 'cancelled'],
      ['CalculatorTest [test]', 'cancelled'],
    ]);
  });
});

describe('RunModel output', () => {
  // fail.txt: 5 testStdOut on channel assert-history, 1 testFailed, 2 testStdErr of suites, in this order.
  const output = (): PanelState['output'] => runOf('fail.txt').state().output.filter((chunk) => chunk.test !== '');

  it('keeps every output message in arrival order, each under its node', () => {
    expect(output().map((chunk) => chunk.test)).toEqual(['0:3', '0:4', '0:4', '0:2', '0:7', '0:1', '0:11', '0:12']);
  });

  it('files a channel message under its channel, with its level, outside the Output tab', () => {
    expect(output()[0]).toEqual({
      test: '0:3',
      text: 'Assertion history:\n  ✓ Successful assertion that `2` is the same.',
      level: 'info',
      channel: 'assert-history',
      flags: { separation: 'default', card: false, testOnly: false },
      output: false,
    });
  });

  it('keeps the first non-blank icon and color hint of each channel (criteria 40, 41)', () => {
    const model = new RunModel();
    model.runStarted(['C:/project']);
    model.processStarted(0, 'C:/project');
    model.stdout(0, "##teamcity[testStarted name='t' nodeId='1' parentNodeId='0']");
    model.stdout(0, "##teamcity[testStdOut name='t' out='a' channel='sql' icon='' color='red' nodeId='1']");
    model.stdout(0, "##teamcity[testStdOut name='t' out='b' channel='sql' icon='database' color='blue' nodeId='1']");
    model.stdout(0, "##teamcity[testStdOut name='t' out='c' channel='plain' nodeId='1']");
    model.stdout(0, "##teamcity[testStdOut name='t' out='d' icon='bench' nodeId='1']");

    expect(model.state().channelHints).toEqual({ sql: { icon: 'database', color: 'red' } });
  });

  it('puts a failure into Output and All as stderr, message then details (criterion 28)', () => {
    const failure = output()[2];

    expect(failure?.output).toBe(true);
    expect(failure?.level).toBe('stderr');
    expect(failure?.channel).toBeUndefined();
    expect(failure?.text.startsWith('\nFailed assertion that `4` is the same as `5`: expected `5`, got `4`.\nTesto\\Assert\\State')).toBe(
      true,
    );
    expect(failure?.text.endsWith('\n')).toBe(true);
  });

  it('ends a comparison failure with its expected and actual values, in the IntelliJ console form', () => {
    // fail.txt: failsOnPurpose fails with expected='5' actual='4'.
    expect(output()[2]?.text.endsWith('\nExpected :5\nActual   :4\n')).toBe(true);
  });

  it('puts output with no channel into the Output tab', () => {
    expect(output()[3]).toEqual({ test: '0:2', text: 'Test case failed: 1 test(s) failed', output: true });
  });

  /** The run-level messages a run of one process gives, in arrival order. */
  function runLevel(lines: readonly string[]): PanelState['output'] {
    return run({ lines }).state().output.filter((chunk) => chunk.test === '');
  }

  it('puts the process lines that are no service messages into Output, stderr ones as stderr (criterion 28)', () => {
    const model = new RunModel();
    model.runStarted(['C:/project']);
    model.processStarted(0, 'C:/project');
    // fail.txt starts with Testo's banner: its version line, a blockOpened service message, then the PHP line.
    for (const line of fixture('fail.txt').slice(0, 3)) {
      model.stdout(0, line);
    }
    model.stderr(0, 'PHP Warning:  Undefined variable $x');

    expect(model.state().output).toEqual([
      { test: '', text: '\u001b[1mTesto\u001b[0m\u001b[2m v0.10.63\u001b[0m\n', output: true },
      { test: '', text: '\u001b[36;1mPHP:\u001b[0m 8.4.23 NTS (cli, memory: 2G)\n', output: true },
      { test: '', text: 'PHP Warning:  Undefined variable $x\n', level: 'stderr', output: true },
    ]);
  });

  it('puts a standalone message into Output, an ERROR one as stderr (criterion 28)', () => {
    // Testo's Formatter::message: text and status NORMAL or ERROR, no nodeId.
    expect(
      runLevel([
        "##teamcity[message text='Bootstrap failed' status='ERROR']",
        "##teamcity[message text='Listener note' status='NORMAL']",
      ]),
    ).toEqual([
      { test: '', text: 'Bootstrap failed', level: 'stderr', output: true },
      { test: '', text: 'Listener note', output: true },
    ]);
  });

  it('shows a build problem once per identity in Output and All, as testo-plugin writes it (criterion 38)', () => {
    const problem = "##teamcity[buildProblem description='No tests were executed' identity='empty-run']";
    const line = '\n⚠ Build problem [empty-run]: No tests were executed\n';

    expect(runLevel([problem, problem])).toEqual([{ test: '', text: line, level: 'stderr', output: true, notice: true }]);
  });

  it('dedups a build problem with no identity by its description and writes no brackets', () => {
    const problem = "##teamcity[buildProblem description='No tests were executed']";

    expect(runLevel([problem, problem, "##teamcity[buildProblem description='Other']"]).map((chunk) => chunk.text)).toEqual([
      '\n⚠ Build problem: No tests were executed\n',
      '\n⚠ Build problem: Other\n',
    ]);
  });

  it('puts the text of a folder that could not run or a failed spawn into Output as stderr (criterion 7)', () => {
    expect(run({ notFound: true }).state().output).toEqual([
      { test: '', text: 'Testo is not found at C:/project/vendor/bin/testo.\n', level: 'stderr', output: true },
    ]);
    expect(run({ spawnFails: true, exitCode: null }).state().output).toEqual([
      { test: '', text: 'Could not start php: spawn php ENOENT.\n', level: 'stderr', output: true },
    ]);
  });
});

describe('RunModel nodes', () => {
  const started = (nodeId: string, parentNodeId: string, name: string, suite = false): string =>
    `##teamcity[${suite ? 'testSuiteStarted' : 'testStarted'} name='${name}' nodeId='${nodeId}' parentNodeId='${parentNodeId}']`;
  const finished = (nodeId: string, duration: number): string =>
    `##teamcity[testFinished name='t' duration='${String(duration)}' status='passed' nodeId='${nodeId}']`;

  it('puts a node whose parent is not known yet under the root and moves it when the parent arrives', () => {
    const model = new RunModel();
    model.stdout(0, started('3', '2', 'early'));
    expect(model.state().root.children).toEqual(['0:3']);

    model.stdout(0, started('2', '0', 'Suite', true));
    const state = model.state();
    expect(state.root.children).toEqual(['0:2']);
    expect(state.nodes['0:2']?.children).toEqual(['0:3']);
  });

  it('gives a finished test its duration and a group the sum of its children', () => {
    const model = new RunModel();
    for (const line of [started('1', '0', 'Suite', true), started('2', '1', 'a'), finished('2', 107), started('3', '1', 'b'), finished('3', 18)]) {
      model.stdout(0, line);
    }
    const state = model.state();

    expect(state.nodes['0:2']?.duration).toBe(107);
    expect(state.nodes['0:1']?.duration).toBe(125);
  });

  it('keeps the description and the location hint of a node', () => {
    const model = new RunModel();
    model.stdout(0, "##teamcity[testStarted name='a' metainfo='Adds two numbers' locationHint='php_qn://C:/p/T.php::\\T::a' nodeId='2' parentNodeId='0']");

    expect(model.state().nodes['0:2']).toMatchObject({ description: 'Adds two numbers', locationHint: 'php_qn://C:/p/T.php::\\T::a' });
  });
});

describe('RunModel runs of several processes', () => {
  /** fail.txt fed once per process; [folders] gives each process its folder. */
  function multi(folders: readonly string[], processFolders: readonly string[]): PanelState {
    const model = new RunModel();
    model.runStarted(folders);
    processFolders.forEach((folder, process) => {
      model.processStarted(process, folder);
      for (const line of fixture('fail.txt')) {
        model.stdout(process, line);
      }
      model.processExited(process, 1);
    });
    model.runEnded(false);
    return model.state();
  }

  it('hangs the top-level suites of every process of one folder under the root, without an id clash', () => {
    const state = multi(['C:/project'], ['C:/project', 'C:/project']);

    expect(state.root.children.map((id) => state.nodes[id]?.name)).toEqual(['Unit', 'Sources', 'Unit', 'Sources']);
    expect(new Set(state.root.children).size).toBe(4);
    expect(state.counters).toContainEqual({ status: 'passed', count: 8 });
  });

  it('puts one group per folder between the root and the suites when the run spans folders', () => {
    const state = multi(['C:/a', 'C:/b'], ['C:/a', 'C:/b']);
    const groups = state.root.children.map((id) => state.nodes[id]);

    expect(groups.map((group) => group?.name)).toEqual(['a', 'b']);
    expect(groups[0]?.children.map((id) => state.nodes[id]?.name)).toEqual(['Unit', 'Sources']);
  });

  it('gives a folder group the worst status of its children', () => {
    const state = multi(['C:/a', 'C:/b'], ['C:/a', 'C:/b']);

    expect(state.nodes[state.root.children[0] ?? '']?.status).toBe('failed');
  });
});

describe('worstStatus', () => {
  it('orders aborted > error > failed > cancelled > risky > flaky > skipped > passed', () => {
    const order = ['aborted', 'error', 'failed', 'cancelled', 'risky', 'flaky', 'skipped', 'passed'] as const;
    order.forEach((status, index) => {
      expect(worstStatus(order.slice(index).reverse())).toBe(status);
    });
    expect(worstStatus([])).toBeUndefined();
  });
});

describe('RunModel time and assertions', () => {
  /** A clock that reads [times] one call at a time. */
  function clock(...times: number[]): () => number {
    return () => times.shift() ?? 0;
  }

  it('shows the run time and its phases from the run, test and process marks', () => {
    // Clock reads: processStarted, testStarted, testFinished, runEnded, state.
    const model = new RunModel(clock(1_000, 1_400, 1_800, 2_600, 9_000));
    model.runStarted(['C:/project']);
    model.processStarted(0, 'C:/project');
    model.stdout(0, "##teamcity[testStarted name='a' nodeId='1' parentNodeId='0']");
    model.stdout(0, "##teamcity[testFinished name='a' duration='300' status='passed' nodeId='1']");
    model.processExited(0, 0);
    model.runEnded(false);

    expect(model.state().time).toEqual({
      text: '1.60 sec',
      tooltip: [
        { label: 'Total', value: '1.60 sec', bold: true },
        { label: 'Startup', value: '0.40 sec', bold: false },
        { label: 'Tests', value: '0.40 sec', bold: false },
        // 300 ms summed in a 400 ms window: a factor of 0.75, under 1 / 1.05.
        { label: 'Tests, summed', value: '0.30 sec', bold: false },
        { label: 'Post-processing', value: '0.80 sec', bold: false },
      ],
    });
  });

  it('sums the assertions into the total tooltip', () => {
    // fail.txt: assertions 1 on adds, standaloneFunction and both data sets.
    expect(runOf('fail.txt').state().totalTooltip).toBe('6 of 6 tests finished, 4 assertions. Click to show the whole tree');
  });

  it('leaves the assertions out of the total tooltip when none arrived', () => {
    const lines = [
      "##teamcity[testStarted name='a' nodeId='1' parentNodeId='0']",
      "##teamcity[testFinished name='a' duration='3' status='passed' nodeId='1']",
      "##teamcity[testStarted name='b' nodeId='2' parentNodeId='0']",
      "##teamcity[testFinished name='b' duration='3' status='passed' nodeId='2']",
    ];

    expect(run({ lines, exitCode: 0 }).state().totalTooltip).toBe('2 of 2 tests finished. Click to show the whole tree');
  });
});

describe('RunModel without output', () => {
  it('keeps no output, but counts and judges the run as one that keeps it (S7 criterion 3)', () => {
    const lean = new RunModel(Date.now, { keepOutput: false });
    const full = new RunModel();
    for (const model of [lean, full]) {
      model.runStarted(['C:/project']);
      model.processStarted(0, 'C:/project');
      for (const line of fixture('fail.txt')) {
        model.stdout(0, line);
      }
      model.stderr(0, 'Deprecated: x');
      model.processExited(0, 1);
      model.runEnded(false);
    }

    expect(lean.state().output).toEqual([]);
    expect(full.state().output.length).toBeGreaterThan(0);
    expect([lean.state().counters, lean.state().verdict]).toEqual([full.state().counters, full.state().verdict]);
  });
});
