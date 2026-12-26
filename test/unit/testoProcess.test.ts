import { EventEmitter } from 'node:events';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import * as path from 'node:path';
import { PassThrough } from 'node:stream';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { StopSource } from '../../src/testo/debugRun';
import { spawnFile } from '../../src/testo/spawnFile';
import { runProcess, type ChildProcessLike, type ProcessSpec } from '../../src/testo/testoProcess';

/** A child process the test closes by hand. */
class FakeChild extends EventEmitter implements ChildProcessLike {
  readonly stdout = new PassThrough();
  readonly stderr = new PassThrough();
  kills = 0;

  kill(): void {
    this.kills += 1;
  }

  close(code: number | null): void {
    this.stdout.end();
    this.stderr.end();
    this.emit('close', code);
  }
}

interface Heard {
  readonly output: string[];
  readonly events: string[];
  readonly warnings: string[];
  readonly errors: string[];
}

function specFor(child: FakeChild, heard: Heard, extra: Partial<ProcessSpec> = {}): ProcessSpec {
  return {
    output: { output: (line) => heard.output.push(line), readLine: (line) => heard.output.push(`read: ${line}`) },
    command: { file: 'docker', args: ['exec', 'c1'], echo: 'docker exec c1' },
    startError: (reason) => `Could not start docker: ${reason}. Check testo.commandPrefix.`,
    cwd: '/w',
    folder: '/w',
    index: 0,
    listener: {
      processStarted: (index) => heard.events.push(`started ${String(index)}`),
      stdout: () => undefined,
      stderr: () => undefined,
      processFailed: (index, reason) => heard.events.push(`failed ${String(index)}: ${reason}`),
      processExited: (index, code) => heard.events.push(`exited ${String(index)}: ${String(code)}`),
    },
    warn: (message) => heard.warnings.push(message),
    error: (message) => heard.errors.push(message),
    spawn: () => child,
    ...extra,
  };
}

const fresh = (): Heard => ({ output: [], events: [], warnings: [], errors: [] });

describe('runProcess', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('echoes the command and reports the exit code when the process closes', async () => {
    const child = new FakeChild();
    const heard = fresh();
    const end = runProcess(specFor(child, heard), new StopSource().token);
    child.close(0);
    await expect(end).resolves.toBe('closed');
    expect(heard.output).toEqual(['> docker exec c1', 'Testo exited with code 0.']);
    expect(heard.events).toEqual(['started 0', 'exited 0: 0']);
  });

  it('gives the listener the command, the host cwd and the container record of criterion 24', async () => {
    const child = new FakeChild();
    const launches: unknown[] = [];
    const container = { prefix: ['docker', 'exec', 'c1'], mappings: [{ host: '/w', container: '/app' }], echo: 'docker exec c1', cwd: '/app' };
    const spec = specFor(child, fresh(), {
      command: { file: 'docker', args: ['exec', 'c1'], echo: 'docker exec c1', container },
      listener: { ...specFor(child, fresh()).listener, processStarted: (_index, _folder, launch) => launches.push(launch) },
    });
    const end = runProcess(spec, new StopSource().token);
    child.close(0);
    await end;
    expect(launches).toEqual([{ command: ['docker', 'exec', 'c1'], cwd: '/w', container }]);
  });

  it('gives no container record for a command without one', async () => {
    const child = new FakeChild();
    const launches: unknown[] = [];
    const spec = specFor(child, fresh(), {
      listener: { ...specFor(child, fresh()).listener, processStarted: (_index, _folder, launch) => launches.push(launch) },
    });
    const end = runProcess(spec, new StopSource().token);
    child.close(0);
    await end;
    expect(launches).toEqual([{ command: ['docker', 'exec', 'c1'], cwd: '/w' }]);
  });

  it('says it cannot start a command that spawn refuses', async () => {
    const heard = fresh();
    const spec = specFor(new FakeChild(), heard, {
      spawn: () => {
        throw new Error('spawn EINVAL');
      },
    });
    await expect(runProcess(spec, new StopSource().token)).resolves.toBe('failed');
    expect(heard.output).toEqual(['> docker exec c1', 'Could not start docker: spawn EINVAL. Check testo.commandPrefix.']);
    expect(heard.events).toEqual(['started 0', 'failed 0: spawn EINVAL', 'exited 0: null']);
  });

  it('shows a start failure as a notification too, not only in the run output (#628)', async () => {
    const thrown = fresh();
    await runProcess(specFor(new FakeChild(), thrown, { spawn: () => { throw new Error('spawn EINVAL'); } }), new StopSource().token);
    expect(thrown.errors).toEqual(['Could not start docker: spawn EINVAL. Check testo.commandPrefix.']);
    const child = new FakeChild();
    const emitted = fresh();
    const end = runProcess(specFor(child, emitted), new StopSource().token);
    child.emit('error', new Error('spawn docker ENOENT'));
    child.close(-4058);
    await expect(end).resolves.toBe('failed');
    expect(emitted.errors).toEqual(['Could not start docker: spawn docker ENOENT. Check testo.commandPrefix.']);
  });

  it('kills the client at once on a cancel without a prefix', async () => {
    const child = new FakeChild();
    const stop = new StopSource();
    const end = runProcess(specFor(child, fresh()), stop.token);
    stop.stop();
    expect(child.kills).toBe(1);
    child.close(null);
    await expect(end).resolves.toBe('closed');
  });

  it('under a prefix, stops PHP in the container before it kills the client (criterion 13)', async () => {
    const child = new FakeChild();
    const stop = new StopSource();
    let release: (pid: string | undefined) => void = () => undefined;
    const stopInContainer = vi.fn(
      () =>
        new Promise<string | undefined>((resolve) => {
          release = resolve;
        }),
    );
    const end = runProcess(specFor(child, fresh(), { stopInContainer }), stop.token);
    stop.stop();
    expect(stopInContainer).toHaveBeenCalledOnce();
    expect(child.kills).toBe(0);
    release('42');
    await vi.advanceTimersByTimeAsync(0);
    expect(child.kills).toBe(1);
    child.close(143);
    await expect(end).resolves.toBe('closed');
  });

  it('abandons a process whose output stays open 10 seconds after a cancel, naming its pid (criterion 14)', async () => {
    const child = new FakeChild();
    const heard = fresh();
    const stop = new StopSource();
    const afterAbandoned = vi.fn();
    const end = runProcess(specFor(child, heard, { stopInContainer: () => Promise.resolve('42'), afterAbandoned }), stop.token);
    stop.stop();
    await vi.advanceTimersByTimeAsync(9_999);
    expect(heard.warnings).toEqual([]);
    await vi.advanceTimersByTimeAsync(1);
    await expect(end).resolves.toBe('abandoned');
    expect(heard.warnings).toEqual(['Testo may still be running in the container (pid 42).']);
    expect(heard.output.at(-1)).toBe('Testo may still be running in the container (pid 42).');
    expect(heard.events).toEqual(['started 0', 'exited 0: null']);
    expect(afterAbandoned).not.toHaveBeenCalled();
  });

  it('cleans up after an abandoned process once it closes, and reads none of its late output (criteria 14, 19)', async () => {
    const child = new FakeChild();
    const heard = fresh();
    const stop = new StopSource();
    const afterAbandoned = vi.fn();
    const end = runProcess(specFor(child, heard, { stopInContainer: () => Promise.resolve(undefined), afterAbandoned }), stop.token);
    stop.stop();
    await vi.advanceTimersByTimeAsync(10_000);
    await expect(end).resolves.toBe('abandoned');
    expect(heard.warnings).toEqual(['Testo may still be running in the container.']);
    const before = [...heard.output];
    child.stdout.write('late line\n');
    await vi.advanceTimersByTimeAsync(0);
    child.close(0);
    expect(afterAbandoned).toHaveBeenCalledOnce();
    expect(heard.output).toEqual(before);
    expect(heard.events).toEqual(['started 0', 'exited 0: null']);
  });
});

describe('runProcess stopped on Windows (#628)', () => {
  it.runIf(process.platform === 'win32')('ends the whole process tree, not only the child: a .bat wrapper is a cmd.exe whose PHP would outlive it', async () => {
    const child = Object.assign(new FakeChild(), { pid: 4242 });
    const stop = new StopSource();
    const killTree = vi.fn<(pid: number, closed: Promise<void>) => Promise<string | undefined>>(() => Promise.resolve(undefined));
    const end = runProcess(specFor(child, fresh(), { killTree }), stop.token);
    stop.stop();
    expect(killTree).toHaveBeenCalledWith(4242, expect.any(Promise));
    expect(child.kills).toBe(0);
    child.close(1);
    await expect(end).resolves.toBe('closed');
  });

  it.runIf(process.platform === 'win32')('kills the child itself when the tree kill fails', async () => {
    const child = Object.assign(new FakeChild(), { pid: 4242 });
    const stop = new StopSource();
    const end = runProcess(specFor(child, fresh(), { killTree: () => Promise.resolve('taskkill could not start') }), stop.token);
    stop.stop();
    await vi.waitFor(() => { expect(child.kills).toBe(1); });
    child.close(1);
    await expect(end).resolves.toBe('closed');
  });

  it.runIf(process.platform === 'win32')('leaves no process of a stopped run whose PHP is a .bat wrapper', async () => {
    const folder = mkdtempSync(path.join(tmpdir(), 'testo-stop-'));
    const pidFile = path.join(folder, 'pid');
    try {
      writeFileSync(path.join(folder, 'sleep.js'), `require('fs').writeFileSync(${JSON.stringify(pidFile)}, String(process.pid));\nsetInterval(() => undefined, 1000);\n`);
      writeFileSync(path.join(folder, 'php.bat'), `@echo off\r\n"${process.execPath}" "%~dp0sleep.js" %*\r\n`);
      const heard = fresh();
      const stop = new StopSource();
      const spec = specFor(new FakeChild(), heard, {
        command: { file: path.join(folder, 'php.bat'), args: ['vendor/bin/testo'], echo: 'php.bat vendor/bin/testo' },
        cwd: folder,
        // The spawn the extension uses, with a real process tree.
        spawn: (file, args, options) => spawnFile(file, args, { cwd: options.cwd }),
      });
      const end = runProcess(spec, stop.token);
      const pid = await vi.waitFor(() => Number(readFileSync(pidFile, 'utf8')), { timeout: 10_000, interval: 50 });
      stop.stop();
      await expect(end).resolves.toBe('closed');
      await vi.waitFor(() => { expect(alive(pid)).toBe(false); }, { timeout: 5_000, interval: 100 });
    } finally {
      // A process the stop missed would hold the folder and outlive the test run.
      const left = Number(readFileSync(pidFile, { encoding: 'utf8', flag: 'a+' }));
      if (left > 0 && alive(left)) {
        process.kill(left);
      }
      rmSync(folder, { recursive: true, force: true });
    }
  }, 20_000);
});

/** Whether a process [pid] still runs. */
function alive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}
