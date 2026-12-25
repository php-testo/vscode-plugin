import { readFileSync } from 'node:fs';
import * as path from 'node:path';
import { describe, expect, it } from 'vitest';
import { RunModel, type PanelState } from '../../../src/panel/model/runModel';
import { toolbarOf } from '../../../src/panel/model/toolbar';

const lines = readFileSync(path.join(__dirname, '../../fixtures/teamcity/fail.txt'), 'utf8').split(/\r?\n/);

/** Testo's real output of fail.txt, its first [cut] lines (all when undefined), then the end of the run when [ended]. */
function stateOf(cut: number | undefined, ended: boolean): PanelState {
  const model = new RunModel(() => 0);
  model.runStarted(['C:/project']);
  model.processStarted(0, 'C:/project');
  for (const line of lines.slice(0, cut)) {
    model.stdout(0, line);
  }
  if (ended) {
    model.processExited(0, 1);
    model.runEnded(false);
  }
  return model.state();
}

describe('toolbarOf (S12 criterion 3, S13 criterion 7)', () => {
  it('disables Stop, Rerun Failed and Rerun before any run', () => {
    expect(toolbarOf(0, new RunModel(() => 0).state(), false)).toEqual({ stop: false, rerunFailed: false, rerun: false });
  });

  it('enables Stop while a run goes on, then Rerun Failed once it has a failed test and Rerun once it ended', () => {
    expect(toolbarOf(1, stateOf(1, false), false)).toEqual({ stop: true, rerunFailed: false, rerun: false });
    expect(toolbarOf(1, stateOf(undefined, true), false)).toEqual({ stop: false, rerunFailed: true, rerun: true });
  });

  it('disables Rerun Failed when every test passed: the run cut after the first, passed test', () => {
    expect(toolbarOf(1, stateOf(12, true), false)).toEqual({ stop: false, rerunFailed: false, rerun: true });
  });

  it('disables Stop and Rerun Failed for a replay, whose run the native commands do not know, and enables Rerun once it is complete', () => {
    expect(toolbarOf(1, stateOf(undefined, true), true)).toEqual({ stop: false, rerunFailed: false, rerun: true });
    expect(toolbarOf(1, stateOf(1, false), true)).toEqual({ stop: false, rerunFailed: false, rerun: false });
  });
});
