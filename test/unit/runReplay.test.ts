import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import * as path from 'node:path';
import { describe, expect, it } from 'vitest';
import { RunModel } from '../../src/panel/model/runModel';
import { RunRecorder } from '../../src/testo/runArchive';
import type { RunObserver } from '../../src/testo/runObserver';
import { loadReplay, REPLAY_BUSY, REPLAY_NEWER, ReplayClock, replayLog, replayReports } from '../../src/testo/runReplay';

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

  it('keeps the recorded path of a report in its own run folder, so the replay shows the button the live run showed', () => {
    const report = { format: 'html', path: 'd:/proj/run/p0/report.html', name: 'HTML report', folder: 'd:/proj', copy: 'p0/report.html' };

    expect(replayReports([report], 'D:\\proj\\run').buttons('Reveal').map((button) => button.path)).toEqual(['d:/proj/run/p0/report.html']);
  });
});

describe('loadReplay (S7 criteria 14, 16)', () => {
  it('reads run.json and output.log; a newer format or no complete run.json is no replay', () => {
    const folder = mkdtempSync(path.join(tmpdir(), 'testo-replay-'));
    try {
      const manifest = { format: 1, profile: 'run', folders: [], label: 'L', startedAt: 1, request: 'all', versions: { extension: '1' }, retention: 'auto', endedAt: 2 };
      writeFileSync(path.join(folder, 'run.json'), JSON.stringify(manifest));
      writeFileSync(path.join(folder, 'output.log'), '{"e":"runEnded","t":1,"stopped":false}\n');
      expect(loadReplay(folder)).toMatchObject({ kind: 'replay', manifest: { label: 'L' }, log: '{"e":"runEnded","t":1,"stopped":false}\n' });

      writeFileSync(path.join(folder, 'run.json'), JSON.stringify({ ...manifest, endedAt: undefined }));
      expect(loadReplay(folder)).toEqual({ kind: 'invalid' });

      writeFileSync(path.join(folder, 'run.json'), JSON.stringify({ format: 2 }));
      expect(loadReplay(folder)).toEqual({ kind: 'newer' });
    } finally {
      rmSync(folder, { recursive: true, force: true });
    }
    expect(REPLAY_NEWER).toBe('This Testo run was recorded by a newer extension.');
    expect(REPLAY_BUSY).toBe('Wait for the current Testo run to end before loading a replay.');
  });
});
