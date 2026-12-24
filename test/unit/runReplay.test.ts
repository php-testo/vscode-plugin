import { readFileSync } from 'node:fs';
import * as path from 'node:path';
import { describe, expect, it } from 'vitest';
import { RunModel } from '../../src/panel/model/runModel';
import { RunRecorder } from '../../src/testo/runArchive';
import type { RunObserver } from '../../src/testo/runObserver';
import { ReplayClock, replayLog, replayReports } from '../../src/testo/runReplay';

const FIXTURE = readFileSync(path.join(__dirname, '..', 'fixtures', 'teamcity', 'fail.txt'), 'utf8').split(/\r?\n/).filter((line) => line !== '');
const START = 1_700_000_000_000;

/** Feeds the fixture as one live run into [target] and a recorder; each event 7 ms after the one before. Returns the log. */
function liveRun(target: RunObserver, clock: { now: number }, end = true): string {
  const lines: string[] = [];
  const recorder = new RunRecorder(START, (line) => lines.push(line), () => clock.now, () => undefined);
  const both = (call: (observer: RunObserver) => void): void => {
    clock.now += 7;
    call(target);
    call(recorder);
  };
  both((o) => {
    o.runStarted(['d:/proj']);
  });
  both((o) => {
    o.processStarted(0, 'd:/proj', { command: ['php', 'vendor/bin/testo'], cwd: 'd:/proj' });
  });
  for (const line of FIXTURE) {
    both((o) => {
      o.stdout(0, line);
    });
  }
  both((o) => {
    o.stderr(0, 'PHP Warning: x');
  });
  both((o) => {
    o.processExited(0, 1);
  });
  if (end) {
    both((o) => {
      o.runEnded(false);
    });
  }
  return lines.join('\n');
}

function replayed(log: string): RunModel {
  const clock = new ReplayClock(() => 5);
  const model = new RunModel(clock.now);
  replayLog(log, START, model, clock);
  return model;
}

describe('replayLog (S7 criteria 13, 16)', () => {
  it('builds the same panel model as the live run, timings included', () => {
    const clock = { now: START };
    const live = new RunModel(() => clock.now);
    const log = liveRun(live, clock);

    expect(replayed(log).state()).toEqual(live.state());
  });

  it('skips a line that cannot be parsed', () => {
    const clock = { now: START };
    const live = new RunModel(() => clock.now);
    const lines = liveRun(live, clock).split('\n');
    lines.splice(3, 0, '{ broken', '');

    expect(replayed(lines.join('\n')).state()).toEqual(live.state());
  });

  it('ends a log with no run end as stopped, at the time of its last event', () => {
    const clock = { now: START };
    const live = new RunModel(() => clock.now);
    const log = liveRun(live, clock, false);
    live.runEnded(true);

    expect(replayed(log).state()).toEqual(live.state());
    expect(replayed(log).state().verdict).toMatch(/Cancelled$/);
  });

  it('gives the clock back to the real time once the replay is over', () => {
    const clock = new ReplayClock(() => 42);
    replayLog(liveRun(new RunModel(), { now: START }), START, new RunModel(clock.now), clock);

    expect(clock.now()).toBe(42);
  });
});

describe('replayReports (S7 criterion 15)', () => {
  it('gives a ready button per HTML report of run.json, the copy in the run folder first', () => {
    const reports = replayReports(
      [
        { format: 'html', path: 'd:/out/a/index.html', name: 'HTML report', folder: 'd:/proj', copy: 'reports/html/index.html' },
        { format: 'html', path: 'd:/proj/run/p0/html/index.html', name: 'HTML report', folder: 'd:/proj' },
        { format: 'junit', path: 'd:/proj/run/p0/junit.xml', name: 'JUnit report', folder: 'd:/proj' },
      ],
      'd:/proj/run',
    );

    expect(reports.buttons('Reveal').map((button) => [button.path.replace(/\\/g, '/'), button.label, button.look])).toEqual([
      ['d:/proj/run/reports/html/index.html', 'HTML report', 'ready'],
      ['d:/proj/run/p0/html/index.html', 'HTML report 2', 'ready'],
    ]);
    expect(reports.act(reports.buttons('Reveal')[0]?.path ?? '', 'press', 'tab')).toMatchObject({ kind: 'open', how: 'tab' });
  });
});
