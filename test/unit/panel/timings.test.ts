import { describe, expect, it } from 'vitest';
import { formatElapsed, RunTimings, timeTooltip, totalTooltip } from '../../../src/panel/model/timings';

// Cases and expected values ported from testo-plugin TestoRunTimingsTest.kt and TestoTestStatusTest.kt.
describe('RunTimings', () => {
  it('splits the run into phases that add up to the total', () => {
    const timings = new RunTimings();
    timings.noteStart(1_000);
    timings.noteTestStarted(1_400);
    timings.noteTestFinished('a', 300, 1_800);
    timings.noteTestFinished('b', 250, 2_100);
    timings.noteEnd(2_600);

    expect(timings.snapshot(9_999)).toEqual({
      totalMs: 1_600,
      startupMs: 400,
      testsMs: 700,
      summedTestsMs: 550,
      postProcessingMs: 500,
      finished: true,
    });
  });

  it('sums concurrent tests past the window they ran in', () => {
    const timings = new RunTimings();
    timings.noteStart(0);
    timings.noteTestStarted(0);
    timings.noteTestFinished('a', 5_000, 5_000);
    timings.noteTestFinished('b', 5_000, 5_000);
    timings.noteEnd(5_000);

    expect(timings.snapshot(5_000)).toMatchObject({ testsMs: 5_000, summedTestsMs: 10_000 });
  });

  it('lets a restated test replace its own duration', () => {
    const timings = new RunTimings();
    timings.noteStart(0);
    timings.noteTestStarted(0);
    timings.noteTestFinished('a', 1_000, 1_000);
    timings.noteTestFinished('a', 1_500, 2_000);
    timings.noteEnd(2_000);

    expect(timings.snapshot(2_000).summedTestsMs).toBe(1_500);
  });

  it('counts a running run up to now and owes it no post-processing', () => {
    const timings = new RunTimings();
    timings.noteStart(1_000);
    timings.noteTestStarted(1_200);
    timings.noteTestFinished('a', 100, 1_500);

    expect(timings.snapshot(3_000)).toEqual({
      totalMs: 2_000,
      startupMs: 200,
      testsMs: 1_800,
      summedTestsMs: 100,
      postProcessingMs: 0,
      finished: false,
    });
  });

  it('reports only the total of a run that never reached a test', () => {
    const timings = new RunTimings();
    timings.noteStart(1_000);
    timings.noteEnd(1_900);

    expect(timings.snapshot(1_900)).toMatchObject({ totalMs: 900, startupMs: 0, testsMs: 0, postProcessingMs: 0 });
  });

  it('starts at the first process and ignores later starts', () => {
    const timings = new RunTimings();
    timings.noteStart(1_000);
    timings.noteStart(1_500);
    timings.noteEnd(2_000);

    expect(timings.snapshot(2_000).totalMs).toBe(1_000);
  });
});

describe('formatElapsed', () => {
  it.each([
    [250, '0.25 sec'],
    [59_456, '59.46 sec'],
    [63_400, '1 min 03 sec'],
    [3_600_000, '60 min 00 sec'],
  ])('reads %i ms as %s', (ms, text) => {
    expect(formatElapsed(ms)).toBe(text);
  });
});

describe('timeTooltip', () => {
  const base = { totalMs: 1_600, startupMs: 0, testsMs: 0, summedTestsMs: 0, postProcessingMs: 0, finished: true };

  it('always shows the total, in bold', () => {
    expect(timeTooltip(base)).toEqual([{ label: 'Total', value: '1.60 sec', bold: true }]);
  });

  it('shows each phase above zero, in order', () => {
    const lines = timeTooltip({ ...base, startupMs: 400, testsMs: 700, summedTestsMs: 550, postProcessingMs: 500 });

    expect(lines.map((line) => line.label)).toEqual(['Total', 'Startup', 'Tests', 'Tests, summed', 'Post-processing']);
  });

  it('adds the concurrency boost when the summed time is at least 1.05 times the window, and keeps the sum', () => {
    const lines = timeTooltip({ ...base, testsMs: 5_000, summedTestsMs: 10_000 });

    expect(lines.slice(1)).toEqual([
      { label: 'Tests', value: '5.00 sec', bold: false },
      { label: 'Tests, summed', value: '10.00 sec', bold: false },
      { label: 'Concurrency boost', value: '≥2.0x', bold: true },
    ]);
  });

  it('leaves out the summed line when it is level with the window', () => {
    const lines = timeTooltip({ ...base, testsMs: 4_000, summedTestsMs: 4_000 });

    expect(lines.map((line) => line.label)).toEqual(['Total', 'Tests']);
  });

  it('shows the summed line without a boost when it is well under the window', () => {
    const lines = timeTooltip({ ...base, testsMs: 4_000, summedTestsMs: 1_000 });

    expect(lines.map((line) => line.label)).toEqual(['Total', 'Tests', 'Tests, summed']);
  });

  it('shows the summed line when there is no window to compare with', () => {
    const lines = timeTooltip({ ...base, summedTestsMs: 1_000 });

    expect(lines.map((line) => line.label)).toEqual(['Total', 'Tests, summed']);
  });
});

describe('totalTooltip', () => {
  it('names the finished and the total tests', () => {
    expect(totalTooltip(3, 6, undefined)).toBe('3 of 6 tests finished. Click to show the whole tree');
  });

  it('adds the assertions when any arrived', () => {
    expect(totalTooltip(6, 6, 5)).toBe('6 of 6 tests finished, 5 assertions. Click to show the whole tree');
  });
});
