import { readFileSync } from 'node:fs';
import * as path from 'node:path';
import { describe, expect, it } from 'vitest';
import { RunModel } from '../../../src/panel/model/runModel';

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

  it('takes the total as the largest of the summed testCount, the started and the finished tests', () => {
    // fail.txt: testCount 4 and 1, six testStarted, six testFinished.
    expect(runOf('fail.txt').state().progress).toEqual({ finished: 6, total: 6 });
  });
});
