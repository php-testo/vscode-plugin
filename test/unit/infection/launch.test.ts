import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { MutationArchive, newRunDir, readSummary, STREAM_FILE } from '../../../src/testo/infection/archive';
import { mutationRunFate, startMutationRun, type MutationLaunchSpec } from '../../../src/testo/infection/launch';
import { infectionContainer } from '../../../src/testo/infection/container';
import { argument, FakeChild } from './fakeInfection';
import { PathMapper } from '../../../src/testo/pathMapping';

// Spec S9 criteria 6, 9, 12 and 26 end to end over a fake Infection process, with the fate rules of testo-plugin
// `TestoMutationModel.kt:372-385`.
const STREAM = readFileSync('test/fixtures/infection/retry.teamcity.txt', 'utf8');
const TEXT = readFileSync('test/fixtures/infection/retry.mutations.log', 'utf8');
const INDEX = `<?xml version="1.0"?>
<phpunit xmlns="https://schema.phpunit.de/coverage/1.0">
  <project source="/app">
    <directory name="/">
      <file name="A.php" href="A.php.xml"><totals><lines executable="1" executed="1"/></totals></file>
    </directory>
  </project>
</phpunit>
`;

const temporary: string[] = [];

afterEach(() => {
  for (const dir of temporary.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

interface Setup {
  readonly runFolder: string;
  readonly root: string;
  readonly spec: MutationLaunchSpec;
  readonly spawned: { file: string; args: readonly string[]; cwd: string }[];
}

/** A Testo run folder whose process 1 has its reports, and a spec whose spawn hands out [child]. */
function setup(child: FakeChild | Error, archive = new MutationArchive({ now: () => 5000 })): Setup {
  const runFolder = mkdtempSync(path.join(os.tmpdir(), 'testo-launch-'));
  temporary.push(runFolder);
  const processFolder = path.join(runFolder, 'p1');
  mkdirSync(path.join(processFolder, 'coverage-xml'), { recursive: true });
  writeFileSync(path.join(processFolder, 'coverage-xml', 'index.xml'), INDEX);
  writeFileSync(path.join(processFolder, 'coverage-xml', 'A.php.xml'), '<phpunit/>');
  writeFileSync(path.join(processFolder, 'junit.xml'), '<testsuites/>');
  const spawned: Setup['spawned'] = [];
  return {
    runFolder,
    root: path.join(processFolder, 'infection'),
    spawned,
    spec: {
      archive,
      runFolder,
      processIndex: 1,
      title: 'All tests',
      reports: { coverageXml: path.join(processFolder, 'coverage-xml'), junit: path.join(processFolder, 'junit.xml') },
      command: (args) => ({ file: 'php', args: ['vendor/bin/infection', ...args], echo: 'php vendor/bin/infection' }),
      cwd: '/project',
      now: () => 5000,
      spawn: (file, args, options) => {
        spawned.push({ file, args, cwd: options.cwd });
        if (child instanceof Error) {
          throw child;
        }
        return child;
      },
      killTree: () => Promise.resolve(undefined),
      stopTimeoutMs: 20,
    },
  };
}

describe('startMutationRun (spec S9, criteria 6, 26)', () => {
  it('runs Infection on a copy of the reports and keeps the run in the archive', async () => {
    const child = new FakeChild();
    const test = setup(child);
    const launch = startMutationRun(test.spec);
    if (launch.kind !== 'started') {
      throw new Error(launch.message);
    }
    const dir = newRunDir(test.root, 5000);
    expect(launch.dir).toBe(dir);
    const args = test.spawned[0]?.args ?? [];
    expect(test.spawned[0]?.cwd).toBe('/project');
    expect(argument(args, '--coverage')).toBe(path.join(dir, 'coverage'));
    expect(argument(args, '--logger-text')).toBe(path.join(dir, 'mutations.log'));
    expect(argument(args, '--logger-html')).toBe(path.join(dir, 'report.html'));
    expect(readFileSync(path.join(dir, 'coverage', 'junit.xml'), 'utf8')).toBe('<testsuites/>');

    child.stdout.write(STREAM);
    writeFileSync(path.join(dir, 'mutations.log'), TEXT);
    child.close(0);
    const result = await launch.finished;

    expect(result.fate).toBe('keep');
    expect(result.info).toMatchObject({ title: 'All tests', startedAt: 5000, finishedAt: 5000, exitCode: 0, stopped: false });
    expect(result.run.mutants).toHaveLength(19);
    expect(result.run.mutants.every((mutant) => mutant.original !== undefined)).toBe(true);
    expect(existsSync(path.join(dir, 'coverage'))).toBe(false);
    expect(readFileSync(path.join(dir, STREAM_FILE), 'utf8').startsWith('$ php vendor/bin/infection\n')).toBe(true);
    expect(readSummary(dir)).toMatchObject({ exitCode: 0, mutants: 19, escaped: 1 });
    expect(test.spec.archive.load(dir)?.run.score().coveredMsi).toBe(94);
    expect(test.spec.archive.busy(test.runFolder)).toBe(false);
  });

  // Spec S10, criterion 21: a run folder the container does not reach is staged under the project, and comes back.
  it('stages Infection under .testo-staging when the container cannot reach the run folder, then keeps its outputs', async () => {
    const child = new FakeChild();
    const test = setup(child);
    const project = mkdtempSync(path.join(os.tmpdir(), 'testo-project-')).replaceAll('\\', '/');
    temporary.push(project);
    const stops: string[] = [];
    const container = infectionContainer({
      prefix: ['docker', 'exec', 'app'],
      php: 'php',
      phpOptions: [],
      executable: `${project}/vendor/bin/infection`,
      mapper: new PathMapper([{ host: project, container: '/app' }], true),
      cwd: project,
      runId: 'r1',
      processIndex: 1,
    });
    const launch = startMutationRun({
      ...test.spec,
      command: (args, startedAt) => container.command(args, startedAt),
      toInterpreter: (hostPath) => container.toInterpreter(hostPath),
      toHost: (interpreterPath) => container.toHost(interpreterPath),
      ...(container.staging === undefined ? {} : { staging: container.staging }),
      stop: () => {
        stops.push('container');
        return Promise.resolve(undefined);
      },
    });
    if (launch.kind !== 'started') {
      throw new Error(launch.message);
    }
    const args = test.spawned[0]?.args ?? [];
    expect(test.spawned[0]?.file).toBe('docker');
    expect(args).toContain(`/app/.testo-staging/r1/p1/infection/5000/infection.pid`);
    expect(argument(args, '--coverage')).toBe('/app/.testo-staging/r1/p1/infection/5000/coverage');
    expect(argument(args, '--logger-text')).toBe('/app/.testo-staging/r1/p1/infection/5000/mutations.log');
    expect(argument(args, '--logger-html')).toBe('/app/.testo-staging/r1/p1/infection/5000/report.html');
    const staged = path.join(project, '.testo-staging', 'r1', 'p1', 'infection', '5000');
    expect(readFileSync(path.join(staged, 'coverage', 'junit.xml'), 'utf8')).toBe('<testsuites/>');
    expect(existsSync(path.join(launch.dir, 'coverage'))).toBe(false);

    child.stdout.write(STREAM);
    writeFileSync(path.join(staged, 'mutations.log'), TEXT);
    writeFileSync(path.join(staged, 'report.html'), '<html/>');
    child.close(0);
    const result = await launch.finished;

    expect(result.fate).toBe('keep');
    expect(result.run.mutants.every((mutant) => mutant.original !== undefined)).toBe(true);
    expect(readFileSync(path.join(launch.dir, 'report.html'), 'utf8')).toBe('<html/>');
    expect(readFileSync(path.join(launch.dir, 'mutations.log'), 'utf8')).toBe(TEXT);
    expect(existsSync(staged)).toBe(false);
    expect(stops).toEqual([]);
  });

  it('keeps the Testo run busy while Infection runs', async () => {
    const child = new FakeChild();
    const test = setup(child);
    const launch = startMutationRun(test.spec);

    expect(test.spec.archive.busy(test.runFolder)).toBe(true);
    child.close(0);
    if (launch.kind === 'started') {
      await launch.finished;
    }
    expect(test.spec.archive.busy(test.runFolder)).toBe(false);
  });
});

describe('startMutationRun: a start that throws (spec S9, criterion 27)', () => {
  it('releases the Testo run when the run folder cannot be made', () => {
    const test = setup(new FakeChild());
    // A file where the run's folder goes: the stream log cannot be opened, the archive itself stays readable.
    mkdirSync(test.root, { recursive: true });
    writeFileSync(newRunDir(test.root, 5000), 'not a folder');

    expect(() => startMutationRun(test.spec)).toThrow();
    expect(test.spec.archive.busy(test.runFolder)).toBe(false);
  });
});

describe('startMutationRun: a failed run (spec S9, criterion 12)', () => {
  it('discards a run Infection ended before its first mutant, and keeps its log', async () => {
    const child = new FakeChild();
    const test = setup(child);
    const launch = startMutationRun(test.spec);
    if (launch.kind !== 'started') {
      throw new Error(launch.message);
    }
    child.stderr.write('Project tests must be in a passing state.\n');
    child.close(1);
    const result = await launch.finished;

    expect(result.fate).toBe('discard');
    expect(result.outcome).toEqual({ kind: 'exited', exitCode: 1 });
    expect(result.run.log()).toContain('Project tests must be in a passing state.');
    expect(existsSync(launch.dir)).toBe(false);
    expect(test.spec.archive.runs(test.root)).toEqual([]);
  });

  it('discards a run whose process could not start, with the reason', async () => {
    const test = setup(new Error('spawn php ENOENT'));
    const launch = startMutationRun(test.spec);
    if (launch.kind !== 'started') {
      throw new Error(launch.message);
    }
    const result = await launch.finished;

    expect(result.fate).toBe('discard');
    expect(result.info.failureReason).toBe('spawn php ENOENT');
    expect(existsSync(launch.dir)).toBe(false);
  });

  it('keeps a stopped run with no mutant', async () => {
    const child = new FakeChild();
    const test = setup(child, new MutationArchive({ now: () => 5000 }));
    const launch = startMutationRun({
      ...test.spec,
      stopTimeoutMs: 5_000,
      killTree: () => {
        child.close(143);
        return Promise.resolve(undefined);
      },
    });
    if (launch.kind !== 'started') {
      throw new Error(launch.message);
    }
    await launch.stop();
    const result = await launch.finished;

    expect(result.fate).toBe('keep');
    expect(result.info.stopped).toBe(true);
    expect(readSummary(launch.dir)?.stopped).toBe(true);
  });
});

describe('startMutationRun: an unconfirmed stop (spec S9, criterion 9)', () => {
  it('keeps the run and its copy, tells the next start, and clears it once the process closes', async () => {
    let now = 5000;
    const archive = new MutationArchive({ now: () => now });
    const child = new FakeChild();
    const test = setup(child, archive);
    const spec = { ...test.spec, now: () => now };
    const launch = startMutationRun(spec);
    if (launch.kind !== 'started') {
      throw new Error(launch.message);
    }
    await launch.stop();
    const result = await launch.finished;

    expect(result.outcome.kind).toBe('unconfirmed');
    expect(launch.holdsProcess).toBe(true);
    expect(result.run.log()).toContain(
      'Could not confirm that Infection has stopped: Infection did not exit within 0.02 s after it was told to stop. Its temporary files are kept. Use Stop to try again.\n',
    );
    expect(readSummary(launch.dir)?.unconfirmedReason).toBe('Infection did not exit within 0.02 s after it was told to stop');
    expect(existsSync(path.join(launch.dir, 'coverage'))).toBe(true);
    expect(archive.busy(test.runFolder)).toBe(true);

    now = 6000;
    const next = startMutationRun({ ...spec, spawn: () => new FakeChild() });
    expect(next.kind === 'started' ? next.lingering : undefined).toBe(
      'Infection did not exit within 0.02 s after it was told to stop',
    );
    if (next.kind === 'started') {
      void next.stop();
    }

    child.close(143);
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(readSummary(launch.dir)?.unconfirmedReason).toBeUndefined();
    expect(existsSync(path.join(launch.dir, 'coverage'))).toBe(false);
    expect(launch.holdsProcess).toBe(false);
  });

  it('settles released once the process of an unconfirmed stop closes, not before (#673)', async () => {
    const child = new FakeChild();
    const launch = startMutationRun(setup(child).spec);
    if (launch.kind !== 'started') {
      throw new Error(launch.message);
    }
    let released = false;
    void launch.released.then(() => { released = true; });
    await launch.stop();
    await launch.finished;
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(released).toBe(false);

    child.close(143);
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(released).toBe(true);
  });

  it('writes B:300 into the run log on each stop that stays unconfirmed', async () => {
    const child = new FakeChild();
    const test = setup(child, new MutationArchive({ now: () => 5000 }));
    const launch = startMutationRun(test.spec);
    if (launch.kind !== 'started') {
      throw new Error(launch.message);
    }
    const b300 = 'Could not confirm that Infection has stopped: Infection did not exit within 0.02 s after it was told to stop. Its temporary files are kept. Use Stop to try again.';

    await launch.stop();
    await launch.finished;
    expect(launch.run.log().split(b300).length - 1).toBe(1);

    await launch.stop();
    expect(launch.run.log().split(b300).length - 1).toBe(2);
    child.close(143);
  });

  it('refuses a start on a Testo run already deleted', () => {
    const test = setup(new FakeChild());
    rmSync(test.runFolder, { recursive: true, force: true });

    expect(startMutationRun(test.spec)).toEqual({ kind: 'refused', message: 'This Testo run is being deleted from the run history.' });
  });
});

describe('mutationRunFate (`KI:TestoMutationModel.kt:372-385`)', () => {
  it('keeps a run with mutants, a stopped one and a clean exit; discards a failure before the first mutant', () => {
    expect(mutationRunFate({ stopped: false, exitCode: 0, mutants: 0 })).toBe('keep');
    expect(mutationRunFate({ stopped: false, exitCode: 2, mutants: 3 })).toBe('keep');
    expect(mutationRunFate({ stopped: true, exitCode: null, mutants: 0 })).toBe('keep');
    expect(mutationRunFate({ stopped: false, exitCode: 1, mutants: 0 })).toBe('discard');
  });
});
