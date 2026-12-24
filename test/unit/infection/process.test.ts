import { EventEmitter } from 'node:events';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { PassThrough } from 'node:stream';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MutationRun } from '../../../src/testo/infection/model';
import {
  mayLingerText,
  PREFIX_REFUSED,
  signalTree,
  startInfection,
  treeKillCommand,
  unconfirmedRestoredText,
  unconfirmedText,
  type InfectionProcessSpec,
  type ToolChild,
} from '../../../src/testo/infection/process';
import { MutationStream } from '../../../src/testo/infection/stream';

// Spec S9 criteria 6 and 9, with the cases of testo-plugin `TestoToolProcessTest.kt` that a Node child process has.

/** A child process the test writes to and closes by hand. */
class FakeChild extends EventEmitter implements ToolChild {
  readonly stdout = new PassThrough();
  readonly stderr = new PassThrough();

  constructor(readonly pid: number | undefined = 4242) {
    super();
  }

  close(code: number | null): void {
    this.stdout.end();
    this.stderr.end();
    // A child's 'close' comes after its streams have ended.
    setImmediate(() => this.emit('close', code));
  }
}

const temporary: string[] = [];

afterEach(() => {
  for (const dir of temporary.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

interface Harness {
  readonly spec: InfectionProcessSpec;
  readonly run: MutationRun;
  readonly recorded: string[];
  readonly kills: number[];
  readonly coverage: string;
  released: number;
}

function harness(child: FakeChild | Error, extra: Partial<InfectionProcessSpec> = {}): Harness {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'testo-infection-'));
  temporary.push(dir);
  const coverage = path.join(dir, 'coverage');
  mkdirSync(coverage);
  writeFileSync(path.join(coverage, 'junit.xml'), 'input');
  const run = new MutationRun();
  const recorded: string[] = [];
  const kills: number[] = [];
  const state: Harness = {
    run,
    recorded,
    kills,
    coverage,
    released: 0,
    spec: {
      command: { file: 'php', args: ['vendor/bin/infection', '--threads=4'], echo: 'php vendor/bin/infection --threads=4' },
      cwd: dir,
      stream: new MutationStream(run, { onLine: (line) => recorded.push(line) }),
      coverage,
      onReleased: () => {
        state.released += 1;
      },
      spawn: () => {
        if (child instanceof Error) {
          throw child;
        }
        return child;
      },
      killTree: (pid) => {
        kills.push(pid);
        return Promise.resolve(undefined);
      },
      stopTimeoutMs: 20,
      ...extra,
    },
  };
  return state;
}

describe('startInfection (spec S9, criterion 6)', () => {
  it('records the command first, feeds the stream and deletes the coverage copy once Infection exits', async () => {
    const child = new FakeChild();
    const test = harness(child);
    const infection = startInfection(test.spec);
    child.stdout.write("##teamcity[testCount count='7']\nbanner");
    child.stdout.write(' line\n');
    child.stderr.write('a warning\n');
    child.close(0);

    expect(await infection.ended).toEqual({ kind: 'exited', exitCode: 0 });
    expect(test.recorded).toEqual(['$ php vendor/bin/infection --threads=4', "##teamcity[testCount count='7']", 'banner line', 'a warning']);
    expect(test.run.expected).toBe(7);
    expect(test.run.log()).toBe('$ php vendor/bin/infection --threads=4\nbanner line\na warning\n');
    expect(existsSync(test.coverage)).toBe(false);
    expect(test.released).toBe(1);
    expect(infection.holdsProcess).toBe(false);
  });

  it('reads the last line without a line break', async () => {
    const child = new FakeChild();
    const test = harness(child);
    const infection = startInfection(test.spec);
    child.stdout.write('Mutation Score Indicator (MSI): 94%');
    child.close(0);

    await infection.ended;
    expect(test.recorded).toContain('Mutation Score Indicator (MSI): 94%');
  });

  it('gives the exit code Infection ended with', async () => {
    const child = new FakeChild();
    const infection = startInfection(harness(child).spec);
    child.close(23);

    expect(await infection.ended).toEqual({ kind: 'exited', exitCode: 23 });
  });

  it('tells a start that throws, and releases the inputs', async () => {
    const test = harness(new Error('spawn php ENOENT'));
    const infection = startInfection(test.spec);

    expect(await infection.ended).toEqual({ kind: 'notStarted', reason: 'spawn php ENOENT' });
    expect(existsSync(test.coverage)).toBe(false);
    expect(test.released).toBe(1);
  });

  it('starts nothing under a command prefix, whose tree a local kill cannot stop, and releases the inputs', async () => {
    const child = new FakeChild();
    const spawned: string[] = [];
    const test = harness(child, {
      command: {
        file: 'docker',
        args: ['exec', 'app', 'php', 'vendor/bin/infection'],
        echo: 'docker exec app php vendor/bin/infection',
        container: { prefix: ['docker', 'exec', 'app'], mappings: [], echo: 'php vendor/bin/infection', cwd: '/app' },
      },
      spawn: (file) => {
        spawned.push(file);
        return child;
      },
    });
    const infection = startInfection(test.spec);

    expect(await infection.ended).toEqual({ kind: 'notStarted', reason: PREFIX_REFUSED });
    expect(spawned).toEqual([]);
    expect(test.released).toBe(1);
  });

  // Spec S10, criteria 13, 21: under a prefix with its stop, Infection runs, and a stop kills it in the container first.
  it('runs under a command prefix with a container stop, which kills in the container before the local client', async () => {
    const child = new FakeChild();
    const order: string[] = [];
    const test = harness(child, {
      command: {
        file: 'docker',
        args: ['exec', 'app', 'php', 'vendor/bin/infection'],
        echo: 'docker exec app php vendor/bin/infection',
        container: { prefix: ['docker', 'exec', 'app'], mappings: [], echo: 'php vendor/bin/infection', cwd: '/app' },
      },
      stopInContainer: () => {
        order.push('container');
        return Promise.resolve('77');
      },
      killTree: (pid) => {
        order.push(`client ${String(pid)}`);
        child.close(137);
        return Promise.resolve(undefined);
      },
    });
    const infection = startInfection(test.spec);
    expect(test.recorded).toEqual(['$ docker exec app php vendor/bin/infection']);

    expect(await infection.stop()).toEqual({ kind: 'stopped', exitCode: 137 });
    expect(order).toEqual(['container', 'client 4242']);
    expect(existsSync(test.coverage)).toBe(false);
    expect(test.released).toBe(1);
  });

  it('kills no local process id once the client closed during the container stop', async () => {
    const child = new FakeChild();
    const test = harness(child, {
      command: {
        file: 'docker',
        args: ['exec', 'app', 'php', 'vendor/bin/infection'],
        echo: 'docker exec app php vendor/bin/infection',
        container: { prefix: ['docker', 'exec', 'app'], mappings: [], echo: 'php vendor/bin/infection', cwd: '/app' },
      },
      stopInContainer: async (closed) => {
        child.close(143);
        await closed;
        return '77';
      },
    });
    const infection = startInfection(test.spec);

    expect(await infection.stop()).toEqual({ kind: 'stopped', exitCode: 143 });
    expect(test.kills).toEqual([]);
  });

  // Spec S10, criteria 14, 21: without the pid nothing in the container was told to stop, so the copy must stay.
  it('leaves the stop unconfirmed and the client and copy alone while the container pid is unknown', async () => {
    const child = new FakeChild();
    const pids: (string | undefined)[] = [undefined, '77'];
    const test = harness(child, {
      command: {
        file: 'docker',
        args: ['exec', 'app', 'php', 'vendor/bin/infection'],
        echo: 'docker exec app php vendor/bin/infection',
        container: { prefix: ['docker', 'exec', 'app'], mappings: [], echo: 'php vendor/bin/infection', cwd: '/app' },
      },
      stopInContainer: () => Promise.resolve(pids.shift()),
      killTree: (pid) => {
        test.kills.push(pid);
        child.close(137);
        return Promise.resolve(undefined);
      },
    });
    const infection = startInfection(test.spec);

    const first = await infection.stop();
    expect(first).toEqual({ kind: 'unconfirmed', reason: "Infection's process id in the container is not known yet" });
    expect(test.kills).toEqual([]);
    expect(infection.holdsProcess).toBe(true);
    expect(existsSync(test.coverage)).toBe(true);
    expect(test.released).toBe(0);

    expect(await infection.stop()).toEqual({ kind: 'stopped', exitCode: 137 });
    expect(test.kills).toEqual([4242]);
    expect(existsSync(test.coverage)).toBe(false);
    expect(test.released).toBe(1);
  });

  it("tells a start that fails with the child's error event", async () => {
    const child = new FakeChild(undefined);
    const test = harness(child);
    const infection = startInfection(test.spec);
    child.emit('error', new Error('spawn php ENOENT'));
    child.close(-4058);

    expect(await infection.ended).toEqual({ kind: 'notStarted', reason: 'spawn php ENOENT' });
    expect(test.released).toBe(1);
  });
});

describe('startInfection: stop (spec S9, criterion 9)', () => {
  it('ends the process tree and gives the code it closed with', async () => {
    const child = new FakeChild();
    const test = harness(child, {
      killTree: (pid) => {
        test.kills.push(pid);
        child.close(143);
        return Promise.resolve(undefined);
      },
    });
    const infection = startInfection(test.spec);

    expect(await infection.stop()).toEqual({ kind: 'stopped', exitCode: 143 });
    expect(await infection.ended).toEqual({ kind: 'stopped', exitCode: 143 });
    expect(test.kills).toEqual([4242]);
    expect(existsSync(test.coverage)).toBe(false);
    expect(test.released).toBe(1);
  });

  it('keeps the run, its inputs and its stop when the tree does not end in time, until a later stop confirms it', async () => {
    const child = new FakeChild();
    const test = harness(child);
    const infection = startInfection(test.spec);

    const first = await infection.stop();
    expect(first).toEqual({ kind: 'unconfirmed', reason: 'Infection did not exit within 0.02 s after it was told to stop' });
    expect(await infection.ended).toEqual(first);
    expect(infection.holdsProcess).toBe(true);
    expect(existsSync(test.coverage)).toBe(true);
    expect(test.released).toBe(0);

    child.stdout.write('late output\n');
    await new Promise((resolve) => setImmediate(resolve));
    expect(test.recorded).not.toContain('late output');

    const second = infection.stop();
    child.close(143);
    expect(await second).toEqual({ kind: 'stopped', exitCode: 143 });
    expect(test.kills).toEqual([4242, 4242]);
    expect(infection.holdsProcess).toBe(false);
    expect(existsSync(test.coverage)).toBe(false);
    expect(test.released).toBe(1);
    expect(await infection.ended).toEqual(first);
  });

  it('gives the reason the tree kill reported when the process stays', async () => {
    const child = new FakeChild();
    const test = harness(child, { killTree: () => Promise.resolve('taskkill exited with code 1: Access is denied.') });
    const infection = startInfection(test.spec);

    expect(await infection.stop()).toEqual({ kind: 'unconfirmed', reason: 'taskkill exited with code 1: Access is denied.' });
    child.close(1);
  });

  it('releases the inputs once an unconfirmed process closes by itself', async () => {
    const child = new FakeChild();
    const test = harness(child);
    const infection = startInfection(test.spec);
    await infection.stop();

    child.close(0);
    await new Promise((resolve) => setTimeout(resolve, 5));

    expect(infection.holdsProcess).toBe(false);
    expect(test.released).toBe(1);
  });

  it('kills no reused process id once an unconfirmed process closed by itself', async () => {
    const child = new FakeChild();
    const test = harness(child);
    const infection = startInfection(test.spec);
    await infection.stop();
    child.close(0);
    await new Promise((resolve) => setTimeout(resolve, 5));

    expect(await infection.stop()).toEqual({ kind: 'stopped', exitCode: 0 });
    expect(test.kills).toEqual([4242]);
  });

  it('kills once for two stops at the same time and gives both the same outcome', async () => {
    const child = new FakeChild();
    const test = harness(child, {
      killTree: (pid) => {
        test.kills.push(pid);
        child.close(143);
        return Promise.resolve(undefined);
      },
    });
    const infection = startInfection(test.spec);

    const [first, second] = await Promise.all([infection.stop(), infection.stop()]);

    expect(first).toEqual({ kind: 'stopped', exitCode: 143 });
    expect(second).toEqual(first);
    expect(test.kills).toEqual([4242]);
  });

  it('leaves the stop unconfirmed in time when the tree kill itself never ends', async () => {
    const child = new FakeChild();
    const test = harness(child, { killTree: () => new Promise<string | undefined>(() => undefined) });
    const infection = startInfection(test.spec);

    expect(await infection.stop()).toEqual({ kind: 'unconfirmed', reason: 'Infection did not exit within 0.02 s after it was told to stop' });
    expect(infection.holdsProcess).toBe(true);
    child.close(1);
  });

  it('tells the tree kill when the process has closed', async () => {
    const child = new FakeChild();
    let closedSeen = false;
    const test = harness(child, {
      killTree: (_pid, closed) => {
        void closed.then(() => {
          closedSeen = true;
        });
        child.close(143);
        return Promise.resolve(undefined);
      },
    });
    const infection = startInfection(test.spec);

    await infection.stop();
    await new Promise((resolve) => setImmediate(resolve));

    expect(closedSeen).toBe(true);
  });

  it('settles and releases the inputs when the coverage copy cannot be deleted, and tells why', async () => {
    const child = new FakeChild();
    const warnings: string[] = [];
    const test = harness(child, {
      remove: () => {
        throw new Error('EBUSY: resource busy or locked');
      },
      warn: (message) => warnings.push(message),
    });
    const infection = startInfection(test.spec);
    const stop = infection.stop();
    child.close(1);

    expect(await stop).toEqual({ kind: 'stopped', exitCode: 1 });
    expect(await infection.ended).toEqual({ kind: 'stopped', exitCode: 1 });
    expect(test.released).toBe(1);
    expect(warnings).toEqual([`Could not delete ${test.coverage}: EBUSY: resource busy or locked`]);
  });

  it('settles when releasing the inputs throws, and tells why', async () => {
    const child = new FakeChild();
    const warnings: string[] = [];
    const test = harness(child, {
      onReleased: () => {
        throw new Error('ENOSPC: no space left on device');
      },
      warn: (message) => warnings.push(message),
    });
    const infection = startInfection(test.spec);
    child.close(0);

    expect(await infection.ended).toEqual({ kind: 'exited', exitCode: 0 });
    expect(await infection.stop()).toEqual({ kind: 'exited', exitCode: 0 });
    expect(warnings).toEqual(['ENOSPC: no space left on device']);
  });

  it('kills nothing after Infection exited', async () => {
    const child = new FakeChild();
    const test = harness(child);
    const infection = startInfection(test.spec);
    child.close(0);
    await infection.ended;

    expect(await infection.stop()).toEqual({ kind: 'exited', exitCode: 0 });
    expect(test.kills).toEqual([]);
    expect(test.released).toBe(1);
  });
});

describe('treeKillCommand (spec S9, criterion 9)', () => {
  it('ends the tree with taskkill on Windows', () => {
    expect(treeKillCommand('win32', 4242)).toEqual({ file: 'taskkill', args: ['/PID', '4242', '/T', '/F'] });
  });

  it('signals the process group elsewhere', () => {
    expect(treeKillCommand('linux', 4242)).toBeUndefined();
    expect(treeKillCommand('darwin', 4242)).toBeUndefined();
  });
});

describe('signalTree (spec S9, criterion 9)', () => {
  it('sends SIGTERM, then SIGKILL after the grace time to a group still running', async () => {
    vi.useFakeTimers();
    try {
      const sent: string[] = [];
      const reason = await signalTree(4242, new Promise<void>(() => undefined), (pid, signal) => sent.push(`${String(pid)} ${signal}`), 3_000);
      expect(reason).toBeUndefined();
      expect(sent).toEqual(['4242 SIGTERM']);
      vi.advanceTimersByTime(3_000);
      expect(sent).toEqual(['4242 SIGTERM', '4242 SIGKILL']);
    } finally {
      vi.useRealTimers();
    }
  });

  it('sends no SIGKILL once the group has closed, since its id may be reused', async () => {
    vi.useFakeTimers();
    try {
      const sent: string[] = [];
      let close: () => void = () => undefined;
      const closed = new Promise<void>((resolve) => {
        close = resolve;
      });
      await signalTree(4242, closed, (pid, signal) => sent.push(`${String(pid)} ${signal}`), 3_000);
      close();
      await Promise.resolve();
      vi.advanceTimersByTime(3_000);
      expect(sent).toEqual(['4242 SIGTERM']);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('the texts of an unconfirmed stop (B:300-302)', () => {
  it('reads as the PhpStorm plugin', () => {
    expect(unconfirmedText('transport lost')).toBe(
      'Could not confirm that Infection has stopped: transport lost. Its temporary files are kept. Use Stop to try again.',
    );
    expect(unconfirmedRestoredText('transport lost')).toBe(
      'The previous session could not confirm that Infection stopped: transport lost. Its temporary files are kept; the process may still be running in that interpreter.',
    );
    expect(mayLingerText('transport lost')).toBe(
      'An earlier Infection process of this run may still be running (transport lost): check the processes in that interpreter.',
    );
  });
});
