import { describe, expect, it } from 'vitest';
import { locationKey, readEventLog, RunRecorder, runLabel, testsFileText } from '../../src/testo/runArchive';

const START = 1_700_000_000_000;

function recorder(clock: { now: number }, failures: unknown[] = [], fail?: (line: string) => boolean) {
  const lines: string[] = [];
  const recording = new RunRecorder(
    START,
    (line) => {
      if (fail?.(line) === true) {
        throw new Error('ENOSPC');
      }
      lines.push(line);
    },
    () => clock.now,
    (error) => failures.push(error),
  );
  return { recording, lines };
}

describe('RunRecorder (S7 criterion 1)', () => {
  it('writes one JSON line per event of the run, with its process and the milliseconds since the run start', () => {
    const clock = { now: START };
    const { recording, lines } = recorder(clock);

    recording.runStarted(['/w']);
    clock.now += 5;
    recording.processStarted(0, '/w', { command: ['php', 'vendor/bin/testo'], cwd: '/w' });
    clock.now += 7;
    recording.stdout(0, "##teamcity[testSuiteStarted name='S']");
    recording.stderr(0, 'Deprecated: x');
    recording.processFailed(1, 'ENOENT');
    recording.processExited(0, 1);
    recording.notice('/w', 'Skipped /x', false);
    clock.now += 3;
    recording.runEnded(true);

    expect(lines.map((line) => JSON.parse(line) as unknown)).toEqual([
      { e: 'runStarted', t: 0, folders: ['/w'] },
      { e: 'processStarted', t: 5, p: 0, folder: '/w', command: ['php', 'vendor/bin/testo'], cwd: '/w' },
      { e: 'stdout', t: 12, p: 0, line: "##teamcity[testSuiteStarted name='S']" },
      { e: 'stderr', t: 12, p: 0, line: 'Deprecated: x' },
      { e: 'processFailed', t: 12, p: 1, message: 'ENOENT' },
      { e: 'processExited', t: 12, p: 0, code: 1 },
      { e: 'notice', t: 12, folder: '/w', text: 'Skipped /x', error: false },
      { e: 'runEnded', t: 15, stopped: true },
    ]);
  });

  it('drops what comes after the run end', () => {
    const { recording, lines } = recorder({ now: START });

    recording.runEnded(false);
    recording.stdout(0, 'late');

    expect(lines).toHaveLength(1);
  });

  it('stops recording at the first write error and reports it once (criterion 6)', () => {
    const failures: unknown[] = [];
    const { recording, lines } = recorder({ now: START }, failures, (line) => line.includes('stdout'));

    recording.runStarted(['/w']);
    recording.stdout(0, 'a');
    recording.stdout(0, 'b');
    recording.runEnded(false);

    expect(lines).toHaveLength(1);
    expect(failures).toHaveLength(1);
  });
});

describe('readEventLog (S7 criteria 1, 16)', () => {
  it('reads back what the recorder wrote, in order', () => {
    const clock = { now: START };
    const { recording, lines } = recorder(clock);
    recording.runStarted(['/w']);
    recording.processStarted(0, '/w');
    recording.stdout(0, 'line');
    recording.processExited(0, null);
    recording.runEnded(false);

    expect(readEventLog(lines.join('\n'))).toEqual([
      { e: 'runStarted', t: 0, folders: ['/w'] },
      { e: 'processStarted', t: 0, p: 0, folder: '/w' },
      { e: 'stdout', t: 0, p: 0, line: 'line' },
      { e: 'processExited', t: 0, p: 0, code: null },
      { e: 'runEnded', t: 0, stopped: false },
    ]);
  });

  it('writes and reads back the container record of a process start (S10 criterion 24)', () => {
    const { recording, lines } = recorder({ now: START });
    const container = { prefix: ['docker', 'exec', '-w', '${containerCwd}', 'c1'], mappings: [{ host: 'd:/p', container: '/app' }], echo: 'docker exec -w /app c1 php x', cwd: '/app' };
    recording.processStarted(0, 'd:/p', { command: ['docker', 'exec', '-w', '/app', 'c1', 'php', 'x'], cwd: 'd:/p', container });

    const written = { e: 'processStarted', t: 0, p: 0, folder: 'd:/p', command: ['docker', 'exec', '-w', '/app', 'c1', 'php', 'x'], cwd: 'd:/p', container };
    expect(JSON.parse(lines[0] ?? '')).toEqual(written);
    expect(readEventLog(lines.join('\n'))).toEqual([written]);
  });

  it('reads a process start whose container record is malformed without it', () => {
    const log = '{"e":"processStarted","t":0,"p":0,"folder":"/w","command":["php"],"cwd":"/w","container":{"prefix":"docker","mappings":[],"echo":"php","cwd":"/app"}}';

    expect(readEventLog(log)).toEqual([{ e: 'processStarted', t: 0, p: 0, folder: '/w', command: ['php'], cwd: '/w' }]);
  });

  it('skips a line that is not a recorded event', () => {
    const log = ['{"e":"stdout","t":1,"p":0,"line":"a"}', '{"e":"stdout","t":1', '{"e":"unknown","t":1}', '{"e":"stdout","t":"1","p":0,"line":"b"}', '', '{"e":"runEnded","t":2,"stopped":false}'].join('\n');

    expect(readEventLog(log)).toEqual([
      { e: 'stdout', t: 1, p: 0, line: 'a' },
      { e: 'runEnded', t: 2, stopped: false },
    ]);
  });
});

describe('runLabel (S7 criterion 2)', () => {
  it('is «All tests» for a run without include', () => {
    expect(runLabel(undefined)).toBe('All tests');
  });

  it("is the first requested item's label, with « and N more» for N further items", () => {
    expect(runLabel(['UserTest'])).toBe('UserTest');
    expect(runLabel(['UserTest', 'testLogin', 'OrderTest'])).toBe('UserTest and 2 more');
  });
});

describe('locationKey (S7 criterion 4)', () => {
  it('is the folder name, «/», and the test id with its path relative to the folder', () => {
    expect(locationKey('api', 'D:\\work\\api', { path: 'd:/work/api/tests/UserTest.php', symbol: '\\Tests\\UserTest', member: 'testLogin' })).toBe(
      'api/tests/UserTest.php::\\Tests\\UserTest::testLogin',
    );
  });

  it('leaves out the data set coordinates and keeps the test type', () => {
    expect(locationKey('w', '/w', { path: '/w/t.php', symbol: '\\T', member: 'm', coordinates: '0:1', kind: 'inline' })).toBe('w/t.php::\\T::m@inline');
  });

  it('gives two folders with the same relative path different keys', () => {
    const location = (root: string) => ({ path: `${root}/tests/A.php`, symbol: '\\A' });

    expect(locationKey('one', '/x/one', location('/x/one'))).not.toBe(locationKey('two', '/y/two', location('/y/two')));
  });
});

describe('testsFileText (S7 criterion 4)', () => {
  it('lists each distinct location key once, in the order the tests started', () => {
    expect(testsFileText(['w/a.php::\\A::x', 'w/b.php::\\B', 'w/a.php::\\A::x'])).toBe('w/a.php::\\A::x\nw/b.php::\\B\n');
  });

  it('gives no file when no test started', () => {
    expect(testsFileText([])).toBeUndefined();
  });

  it('keeps at most 50 000 lines', () => {
    const keys = Array.from({ length: 50_001 }, (_, index) => `w/t.php::\\T::m${String(index)}`);

    expect(testsFileText(keys)?.split('\n').filter((line) => line !== '')).toHaveLength(50_000);
  });
});
