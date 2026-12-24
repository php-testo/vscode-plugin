import { mkdtempSync, readFileSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { readEventLog } from '../../src/testo/runArchive';
import { RunRecording, type LogFile } from '../../src/testo/runRecording';
import { fanOut, silentObserver, type RunObserver } from '../../src/testo/runObserver';

const START = 1_700_000_000_000;
/** Real Testo 0.10.63 output: one passed, one failed, one skipped test, a passed function and two passed data sets. */
const FAIL_LINES = readFileSync(path.join(__dirname, '../fixtures/teamcity/fail.txt'), 'utf8').split(/\r?\n/);

let runFolder: string;

beforeEach(() => {
  runFolder = mkdtempSync(path.join(tmpdir(), 'testo-recording-'));
});

afterEach(() => {
  rmSync(runFolder, { recursive: true, force: true });
});

function recording(failures: string[] = [], folder = runFolder) {
  const clock = { now: START };
  const names: Record<string, string> = { '/w/app': 'app', '/w/lib': 'library' };
  const run = new RunRecording({
    folder,
    startedAt: START,
    now: () => clock.now,
    folderName: (folderPath) => names[folderPath] ?? folderPath,
    failed: (message) => failures.push(message),
  });
  return { run, clock };
}

describe('RunRecording (S7 criteria 1, 3, 4, 6)', () => {
  it('appends each event to output.log in the run folder', () => {
    const { run, clock } = recording();

    run.runStarted(['/w/app']);
    clock.now += 4;
    run.processStarted(0, '/w/app', { command: ['php', 'testo'], cwd: '/w/app' });
    run.stdout(0, 'hello');
    run.runEnded(false);

    expect(readEventLog(readFileSync(path.join(runFolder, 'output.log'), 'utf8'))).toEqual([
      { e: 'runStarted', t: 0, folders: ['/w/app'] },
      { e: 'processStarted', t: 4, p: 0, folder: '/w/app', command: ['php', 'testo'], cwd: '/w/app' },
      { e: 'stdout', t: 4, p: 0, line: 'hello' },
      { e: 'runEnded', t: 4, stopped: false },
    ]);
  });

  it('gives each process its folder name, working directory, command line and exit code, and the counts and verdict', () => {
    const { run } = recording();

    run.runStarted(['/w/app', '/w/lib']);
    run.processStarted(0, '/w/app', { command: ['php', 'vendor/bin/testo'], cwd: '/w/app' });
    for (const line of FAIL_LINES) {
      run.stdout(0, line);
    }
    run.processExited(0, 1);
    run.processStarted(1, '/w/lib', { command: ['php', 'testo', '--path=x'], cwd: '/w/lib/sub' });
    run.processFailed(1, 'ENOENT');
    run.processExited(1, null);
    run.runEnded(false);

    expect(run.summary()).toEqual({
      processes: [
        { folder: 'app', cwd: '/w/app', command: ['php', 'vendor/bin/testo'], exitCode: 1 },
        { folder: 'library', cwd: '/w/lib/sub', command: ['php', 'testo', '--path=x'], exitCode: null },
      ],
      counts: { passed: 4, failed: 1, skipped: 1 },
      verdict: 'failure',
    });
  });

  it('gives a process its container record (S10 criterion 24)', () => {
    const { run } = recording();
    const container = { prefix: ['docker', 'exec', 'c1'], mappings: [{ host: '/w/app', container: '/app' }], echo: 'docker exec c1 php /app/testo', cwd: '/app' };

    run.runStarted(['/w/app']);
    run.processStarted(0, '/w/app', { command: ['docker', 'exec', 'c1', 'php', '/app/testo'], cwd: '/w/app', container });
    run.processExited(0, 0);
    run.runEnded(false);

    expect(run.summary().processes).toEqual([{ folder: 'app', cwd: '/w/app', command: ['docker', 'exec', 'c1', 'php', '/app/testo'], exitCode: 0, container }]);
  });

  it('gives a stopped run with no failure the cancelled success verdict', () => {
    const { run } = recording();

    run.runStarted(['/w/app']);
    run.runEnded(true);

    expect(run.summary()).toEqual({ processes: [], counts: {}, verdict: 'successCancelled' });
  });

  it('writes tests.txt with each distinct key once, and none without keys (criterion 4)', () => {
    const { run } = recording();

    run.writeTests(['app/tests/A.php::\\A::a', 'app/tests/A.php::\\A::a', 'app/tests/B.php::\\B::b']);

    expect(readFileSync(path.join(runFolder, 'tests.txt'), 'utf8')).toBe('app/tests/A.php::\\A::a\napp/tests/B.php::\\B::b\n');
  });

  it('writes no tests.txt when no test started', () => {
    const { run } = recording();

    run.writeTests([]);

    expect(existsSync(path.join(runFolder, 'tests.txt'))).toBe(false);
  });

  it('reports the first write error once and still gives the summary (criterion 6)', () => {
    const failures: string[] = [];
    const { run } = recording(failures, path.join(runFolder, 'missing', 'deeper'));

    run.runStarted(['/w/app']);
    run.processStarted(0, '/w/app', { command: ['php'], cwd: '/w/app' });
    run.processExited(0, 0);
    run.runEnded(false);
    run.writeTests(['app/x']);

    expect(failures).toHaveLength(1);
    expect(failures[0]).toMatch(/^Cannot record the Testo run in .*output\.log: /);
    expect(run.summary().processes).toEqual([{ folder: 'app', cwd: '/w/app', command: ['php'], exitCode: 0 }]);
  });
});

describe('RunRecording output.log file', () => {
  function fakeFile(failOn?: string) {
    const calls: string[] = [];
    const logFile: LogFile = {
      open: (file) => {
        calls.push(`open ${path.basename(file)}`);
        return 7;
      },
      write: (descriptor, text) => {
        if (failOn !== undefined && text.includes(failOn)) {
          throw new Error('ENOSPC');
        }
        calls.push(`write ${String(descriptor)} ${(JSON.parse(text) as { e: string }).e}`);
      },
      close: (descriptor) => calls.push(`close ${String(descriptor)}`),
    };
    return { calls, logFile };
  }

  function run(logFile: LogFile, failures: string[] = []) {
    return new RunRecording({ folder: runFolder, startedAt: START, now: () => START, folderName: (each) => each, failed: (message) => failures.push(message), logFile });
  }

  it('opens output.log once for the whole run and closes it at the run end', () => {
    const { calls, logFile } = fakeFile();
    const recording = run(logFile);

    recording.runStarted(['/w']);
    recording.stdout(0, 'a');
    recording.stdout(0, 'b');
    recording.runEnded(false);

    expect(calls).toEqual(['open output.log', 'write 7 runStarted', 'write 7 stdout', 'write 7 stdout', 'write 7 runEnded', 'close 7']);
  });

  it('closes output.log at the first write error', () => {
    const { calls, logFile } = fakeFile('stderr');
    const failures: string[] = [];
    const recording = run(logFile, failures);

    recording.runStarted(['/w']);
    recording.stderr(0, 'x');
    recording.stdout(0, 'y');
    recording.runEnded(false);

    expect(calls).toEqual(['open output.log', 'write 7 runStarted', 'close 7']);
    expect(failures).toHaveLength(1);
  });
});

describe('fanOut', () => {
  it('gives every event to each observer in order', () => {
    const calls: string[] = [];
    const named = (name: string): RunObserver => ({
      runStarted: (folders) => calls.push(`${name} runStarted ${folders.join()}`),
      processStarted: (process, folder, launch) => calls.push(`${name} processStarted ${String(process)} ${folder} ${launch?.cwd ?? '-'}`),
      stdout: (process, line) => calls.push(`${name} stdout ${String(process)} ${line}`),
      stderr: (process, line) => calls.push(`${name} stderr ${String(process)} ${line}`),
      processFailed: (process, message) => calls.push(`${name} processFailed ${String(process)} ${message}`),
      processExited: (process, code) => calls.push(`${name} processExited ${String(process)} ${String(code)}`),
      notice: (folder, text, isError) => calls.push(`${name} notice ${folder} ${text} ${String(isError)}`),
      runEnded: (stopped) => calls.push(`${name} runEnded ${String(stopped)}`),
    });
    const both = fanOut([named('a'), named('b')]);

    both.runStarted(['/w']);
    both.processStarted(0, '/w', { command: ['php'], cwd: '/c' });
    both.stdout(0, 'o');
    both.stderr(0, 'e');
    both.processFailed(0, 'm');
    both.processExited(0, 2);
    both.notice('/w', 't', true);
    both.runEnded(true);

    expect(calls).toEqual([
      'a runStarted /w', 'b runStarted /w',
      'a processStarted 0 /w /c', 'b processStarted 0 /w /c',
      'a stdout 0 o', 'b stdout 0 o',
      'a stderr 0 e', 'b stderr 0 e',
      'a processFailed 0 m', 'b processFailed 0 m',
      'a processExited 0 2', 'b processExited 0 2',
      'a notice /w t true', 'b notice /w t true',
      'a runEnded true', 'b runEnded true',
    ]);
  });

  it('reaches an observer added to the list after it was made', () => {
    const calls: string[] = [];
    const observers: RunObserver[] = [];
    const later = fanOut(observers);
    observers.push({ ...silentObserver, runEnded: (stopped) => calls.push(String(stopped)) });

    later.runEnded(false);

    expect(calls).toEqual(['false']);
  });
});
