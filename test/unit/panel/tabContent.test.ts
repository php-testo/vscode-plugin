import { readFileSync } from 'node:fs';
import * as path from 'node:path';
import { describe, expect, it } from 'vitest';
import { RunModel, type PanelState } from '../../../src/panel/model/runModel';
import { tabChunks, tabScope } from '../../../src/panel/model/tabContent';

const lines = readFileSync(path.join(__dirname, '../../fixtures/teamcity/fail.txt'), 'utf8').split(/\r?\n/);

/** fail.txt run to its end, with a build problem after it. */
function state(): PanelState {
  const model = new RunModel(() => 0);
  model.runStarted(['C:/project']);
  model.processStarted(0, 'C:/project');
  for (const line of [...lines, "##teamcity[buildProblem description='Late problem' identity='late']"]) {
    model.stdout(0, line);
  }
  model.processExited(0, 1);
  model.runEnded(false);
  return model.state();
}

const idOf = (run: PanelState, name: string): string => Object.values(run.nodes).find((node) => node.name === name)?.id ?? '';

describe('tabScope', () => {
  it('is undefined while nothing is selected: the Output tab of the whole run (criterion 23)', () => {
    expect(tabScope(state(), null, null)).toBeUndefined();
  });

  it('takes a selected group and the nodes under it, aggregated', () => {
    const run = state();
    const scope = tabScope(run, idOf(run, 'CalculatorTest [test]'), null);

    expect(scope?.aggregate).toBe(true);
    expect([...(scope?.tests ?? [])].map((id) => run.nodes[id]?.name)).toEqual(['CalculatorTest [test]', 'adds', 'failsOnPurpose', 'skipped']);
  });

  it('takes only the tests of the pressed counter and their groups (criterion 10a)', () => {
    const run = state();
    const scope = tabScope(run, 'root', 'failed');

    expect([...(scope?.tests ?? [])].map((id) => run.nodes[id]?.name)).toEqual(['Unit', 'CalculatorTest [test]', 'failsOnPurpose']);
  });

  it('takes the whole run\'s tests of the pressed counter while nothing is selected (criterion 10a)', () => {
    const run = state();

    expect(tabScope(run, null, 'failed')).toEqual(tabScope(run, 'root', 'failed'));
  });

  it('takes the selected test alone, not aggregated', () => {
    const run = state();
    const scope = tabScope(run, idOf(run, 'adds'), 'failed');

    expect(scope).toEqual({ tests: new Set([idOf(run, 'adds')]), aggregate: false, root: false });
  });
});

describe('tabChunks', () => {
  it('shows the Output messages of the whole run, run-level ones included, while nothing is selected', () => {
    const run = state();
    const texts = tabChunks(run.output, { kind: 'output', title: 'Output' }, undefined).map((chunk) => chunk.text);

    expect(texts).toContain('Test case failed: 1 test(s) failed');
    expect(texts).toContain('\n⚠ Build problem [late]: Late problem\n');
    expect(texts.some((text) => text.startsWith('Assertion history'))).toBe(false);
  });

  it('shows a channel tab only the messages of its channel among the scope', () => {
    const run = state();
    const scope = tabScope(run, idOf(run, 'adds'), null);
    const chunks = tabChunks(run.output, { kind: 'channel', channel: 'assert-history', title: 'Assert history' }, scope);

    expect(chunks.map((chunk) => [chunk.test, chunk.channel])).toEqual([[idOf(run, 'adds'), 'assert-history']]);
  });

  it('shows a build problem in the All tab of any selection, but not in its Output', () => {
    const run = state();
    const scope = tabScope(run, idOf(run, 'adds'), null);
    const all = tabChunks(run.output, { kind: 'all', title: 'All' }, scope).map((chunk) => chunk.text);
    const output = tabChunks(run.output, { kind: 'output', title: 'Output' }, scope).map((chunk) => chunk.text);

    expect(all).toContain('\n⚠ Build problem [late]: Late problem\n');
    expect(output).not.toContain('\n⚠ Build problem [late]: Late problem\n');
  });
});
