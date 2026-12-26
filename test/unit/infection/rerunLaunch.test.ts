import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MutationArchive, readSummary, RERUNS_DIR, STREAM_FILE } from '../../../src/testo/infection/archive';
import { startMutationRun, type MutationLaunchSpec, type MutationRunResult } from '../../../src/testo/infection/launch';
import type { Mutant } from '../../../src/testo/infection/model';
import { rerunMutants, type RerunSpec } from '../../../src/testo/infection/rerunLaunch';
import { DEFAULT_INFECTION_SETTINGS } from '../../../src/testo/infection/settings';
import { argument, FakeChild } from './fakeInfection';

// Spec S9 criterion 18 over a fake Infection process: a kept run of the PhpStorm plugin's retry fixture, rerun.
const STREAM = readFileSync('test/fixtures/infection/retry.teamcity.txt', 'utf8');
const TEXT = readFileSync('test/fixtures/infection/retry.mutations.log', 'utf8');
const SOURCE = 'plugin/retry/src/Interceptor/RetryPolicyRunInterceptor.php';
const INDEX = `<?xml version="1.0"?>
<phpunit xmlns="https://schema.phpunit.de/coverage/1.0">
  <project source="/app">
    <directory name="/">
      <file name="${SOURCE}" href="${SOURCE}.xml"><totals><lines executable="1" executed="1"/></totals></file>
    </directory>
  </project>
</phpunit>
`;
const ESCAPED = '7fef23dae843ecb8be780d94655a9f77';

const temporary: string[] = [];

afterEach(() => {
  for (const dir of temporary.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

interface Kept {
  readonly kept: MutationRunResult;
  readonly dir: string;
  readonly spec: (targets: readonly Mutant[], children: FakeChild[]) => RerunSpec;
  readonly spawned: (readonly string[])[];
}

/** A Testo run of one process with its reports, and a mutation run of it kept from [stream], the retry fixture by default. */
async function keptRun(stream = STREAM, exitCode = 0): Promise<Kept> {
  const runFolder = mkdtempSync(path.join(os.tmpdir(), 'testo-rerun-'));
  temporary.push(runFolder);
  const processFolder = path.join(runFolder, 'p0');
  mkdirSync(path.join(processFolder, 'coverage-xml'), { recursive: true });
  writeFileSync(path.join(processFolder, 'coverage-xml', 'index.xml'), INDEX);
  mkdirSync(path.dirname(path.join(processFolder, 'coverage-xml', SOURCE)), { recursive: true });
  writeFileSync(path.join(processFolder, 'coverage-xml', `${SOURCE}.xml`), '<phpunit/>');
  writeFileSync(path.join(processFolder, 'junit.xml'), '<testsuites/>');
  const archive = new MutationArchive({ now: () => 5000 });
  const reports = { coverageXml: path.join(processFolder, 'coverage-xml'), junit: path.join(processFolder, 'junit.xml') };
  const spawned: (readonly string[])[] = [];
  let clock = 5000;
  const now = (): number => clock++;
  let queue: FakeChild[] = [];
  const common = {
    archive,
    runFolder,
    reports,
    command: (args: readonly string[]) => ({ file: 'php', args: ['vendor/bin/infection', ...args], echo: 'php vendor/bin/infection' }),
    cwd: '/project',
    now,
    spawn: (_file: string, args: readonly string[]) => {
      spawned.push(args);
      const child = queue.shift();
      if (child === undefined) {
        throw new Error('no child left');
      }
      return child;
    },
    killTree: () => Promise.resolve(undefined),
    stopTimeoutMs: 5_000,
  };
  const first = new FakeChild();
  queue = [first];
  const launchSpec: MutationLaunchSpec = { ...common, processIndex: 0, title: 'All tests' };
  const launch = startMutationRun(launchSpec);
  if (launch.kind !== 'started') {
    throw new Error(launch.message);
  }
  first.stdout.write(stream);
  if (stream === STREAM) {
    writeFileSync(path.join(launch.dir, 'mutations.log'), TEXT);
  }
  first.close(exitCode);
  const kept = await launch.finished;
  return {
    kept,
    dir: launch.dir,
    spawned,
    spec: (targets, children) => {
      queue = children;
      return { ...common, dir: launch.dir, run: kept.run, info: kept.info, targets };
    },
  };
}

/** What Infection prints when it reruns [mutant] and [status] is its verdict. */
function rerunStream(mutant: Mutant, killed: boolean): string {
  const name = `${mutant.mutatorClass} (${mutant.hash})`;
  return [
    `##teamcity[testSuiteStarted name='${SOURCE}' nodeId='f1' locationHint='file:///app/${SOURCE}']`,
    `##teamcity[testStarted name='${name}' nodeId='n1' parentNodeId='f1']`,
    killed ? '' : `##teamcity[testFailed name='${name}' nodeId='n1' message='']`,
    `##teamcity[testFinished name='${name}' nodeId='n1' duration='12']`,
    '',
  ].join('\n');
}

function mutantOf(kept: MutationRunResult, hash: string): Mutant {
  const found = kept.run.mutants.find((each) => each.hash === hash);
  if (found === undefined) {
    throw new Error(hash);
  }
  return found;
}

function rerunDirs(dir: string): string[] {
  const reruns = path.join(dir, RERUNS_DIR);
  return existsSync(reruns) ? readdirSync(reruns) : [];
}

describe('rerunMutants (spec S9, criterion 18)', () => {
  it('reruns one mutant by its ID into reruns/<ms>/ without HTML, and keeps it there', async () => {
    const test = await keptRun();
    const escaped = mutantOf(test.kept, ESCAPED);
    const child = new FakeChild();
    const rerun = rerunMutants(test.spec([escaped], [child]));
    await new Promise((resolve) => setImmediate(resolve));
    const args = test.spawned[1] ?? [];
    const rerunDir = path.join(test.dir, RERUNS_DIR, rerunDirs(test.dir)[0] ?? '');
    expect(argument(args, '--id')).toBe(ESCAPED);
    expect(argument(args, '--filter')).toBe(SOURCE);
    expect(argument(args, '--logger-html')).toBeUndefined();
    expect(argument(args, '--logger-text')).toBe(path.join(rerunDir, 'mutations.log'));
    expect(argument(args, '--coverage')).toBe(path.join(rerunDir, 'coverage'));
    expect(escaped).toMatchObject({ previousStatus: 'escaped', finished: false });

    child.stdout.write(rerunStream(escaped, true));
    child.close(0);
    const result = await rerun.finished;

    expect(result).toMatchObject({ rerun: [escaped], missing: 0, stopped: false });
    expect(result.failure).toBeUndefined();
    expect(escaped).toMatchObject({ status: 'killed', previousStatus: 'escaped', finished: true });
    expect(existsSync(path.join(rerunDir, 'coverage'))).toBe(false);
    expect(readFileSync(path.join(rerunDir, STREAM_FILE), 'utf8').startsWith('$ php vendor/bin/infection\n')).toBe(true);
    expect(readSummary(test.dir)).toMatchObject({ escaped: 0, mutants: 19 });
    const loaded = new MutationArchive().load(test.dir);
    expect(loaded?.run.mutants.find((each) => each.hash === ESCAPED)).toMatchObject({ status: 'killed', previousStatus: 'escaped' });
  });

  it('reruns every mutant of a file in one process over the file', async () => {
    const test = await keptRun();
    const child = new FakeChild();
    const rerun = rerunMutants(test.spec(test.kept.run.mutants, [child]));
    await new Promise((resolve) => setImmediate(resolve));
    const args = test.spawned[1] ?? [];
    expect(argument(args, '--id')).toBeUndefined();
    expect(argument(args, '--filter')).toBe('#/app/plugin/retry/src/Interceptor/RetryPolicyRunInterceptor\\.php#');
    child.close(0);
    const result = await rerun.finished;
    expect(test.spawned).toHaveLength(2);
    expect(result.missing).toBe(19);
    expect(result.failure).toBeUndefined();
  });

  // #508 review of S9.4, point 11: under --git-diff-lines Infection replaces the path filter with the changed files, so
  // every mutant is a process of its own (`KI:TestoMutationService.kt:536-539`).
  it('reruns each mutant by its ID under the git-lines scope, even all mutants of a file', async () => {
    const test = await keptRun();
    const mutants = test.kept.run.mutants;
    const first = new FakeChild();
    const spec: RerunSpec = { ...test.spec(mutants, [first]), settings: { ...DEFAULT_INFECTION_SETTINGS, scope: 'git-lines' } };
    const rerun = rerunMutants(spec);
    await new Promise((resolve) => setImmediate(resolve));
    const args = test.spawned[1] ?? [];
    expect(argument(args, '--id')).toBe(mutants[0]?.hash);
    expect(argument(args, '--filter')).toBe(SOURCE);
    const stopped = rerun.stop();
    first.close(null);
    await stopped;
    await rerun.finished;
    expect(test.spawned).toHaveLength(2);
  });

  it('runs nothing when the Testo run is being deleted, and says so', async () => {
    const test = await keptRun();
    const escaped = mutantOf(test.kept, ESCAPED);
    const spec = test.spec([escaped], []);
    vi.spyOn(spec.archive, 'protectRunInputs').mockReturnValue({ refused: 'This Testo run is being deleted from the run history.' });
    const result = await rerunMutants(spec).finished;
    expect(test.spawned).toHaveLength(1);
    expect(result).toMatchObject({ rerun: [], missing: 1, failure: 'This Testo run is being deleted from the run history.' });
    expect(escaped).toMatchObject({ status: 'escaped', finished: true });
  });

  it('stops at the first failure: the rest are not run and keep their statuses, the failed rerun is discarded', async () => {
    const test = await keptRun();
    const [one, two] = test.kept.run.mutants;
    if (one === undefined || two === undefined) {
      throw new Error('fixture');
    }
    const statuses = [one.status, two.status];
    const first = new FakeChild();
    const rerun = rerunMutants(test.spec([one, two], [first, new FakeChild()]));
    await new Promise((resolve) => setImmediate(resolve));
    // The first process exits 1 having reported nothing.
    first.close(1);
    const ended = await rerun.finished;
    expect(test.spawned).toHaveLength(2);
    expect(ended).toMatchObject({ rerun: [], missing: 2, stopped: false, failure: 'Infection exited with code 1 before mutating anything.' });
    expect([one.status, two.status]).toEqual(statuses);
    expect([one.finished, two.finished]).toEqual([true, true]);
    expect(rerunDirs(test.dir)).toEqual([]);
  });

  it('keeps the status of a mutant no process reported: its code changed and it has another ID now', async () => {
    const test = await keptRun();
    const escaped = mutantOf(test.kept, ESCAPED);
    const child = new FakeChild();
    const rerun = rerunMutants(test.spec([escaped], [child]));
    child.close(0);
    const result = await rerun.finished;
    expect(result).toMatchObject({ rerun: [], missing: 1, stopped: false });
    expect(escaped).toMatchObject({ status: 'escaped', finished: true });
    expect(escaped.previousStatus).toBeUndefined();
  });

  it('runs nothing more after a stop, and records the stopped rerun in the summary', async () => {
    const test = await keptRun();
    const [one, two] = test.kept.run.mutants;
    if (one === undefined || two === undefined) {
      throw new Error('fixture');
    }
    const first = new FakeChild();
    const rerun = rerunMutants(test.spec([one, two], [first, new FakeChild()]));
    await new Promise((resolve) => setImmediate(resolve));
    const stopped = rerun.stop();
    first.close(null);
    await stopped;
    const result = await rerun.finished;
    expect(test.spawned).toHaveLength(2);
    expect(result).toMatchObject({ stopped: true, missing: 2 });
    expect(result.failure).toBeUndefined();
    expect(readSummary(test.dir)?.rerunStopped).toBe(true);
    await rerun.released;
  });
});

// #508 review of S9.4, blocking 1 (criteria 9, 18): a stop Infection does not confirm keeps the process held, as a
// mutation run's own does (launch.ts), until it closes.
describe('rerunMutants after a stop that is not confirmed (criteria 9, 18)', () => {
  it('reports it, holds the process and records it in the summary until the process closes', async () => {
    const test = await keptRun();
    const [one, two] = test.kept.run.mutants;
    if (one === undefined || two === undefined) {
      throw new Error('fixture');
    }
    const first = new FakeChild();
    const spec: RerunSpec = { ...test.spec([one, two], [first, new FakeChild()]), killTree: () => new Promise<undefined>(() => undefined), stopTimeoutMs: 20 };
    const rerun = rerunMutants(spec);
    await new Promise((resolve) => setImmediate(resolve));
    await rerun.stop();
    const result = await rerun.finished;
    expect(result.unconfirmed).toBe('Infection did not exit within 0.02 s after it was told to stop');
    expect(result.stopped).toBe(true);
    expect(test.spawned).toHaveLength(2);
    expect(rerun.holdsProcess).toBe(true);
    expect(readSummary(test.dir)).toMatchObject({ rerunStopped: true, unconfirmedReason: result.unconfirmed });
    expect(readSummary(test.dir)?.unconfirmedAt).toBeGreaterThan(0);
    let released = false;
    void rerun.released.then(() => {
      released = true;
    });
    await new Promise((resolve) => setImmediate(resolve));
    expect(released).toBe(false);

    first.close(null);
    await rerun.released;
    expect(rerun.holdsProcess).toBe(false);
    expect(readSummary(test.dir)?.unconfirmedReason).toBeUndefined();
    expect(readSummary(test.dir)?.unconfirmedAt).toBe(0);
  });
});

// #508 review of S9.4, point 4: a summary that cannot be written does not hide how the rerun ended
// (`KI:TestoMutationService.kt:339-340`, runCatching).
describe('rerunMutants when the summary cannot be written', () => {
  it('still ends with the result, and logs why', async () => {
    const test = await keptRun();
    const escaped = mutantOf(test.kept, ESCAPED);
    const child = new FakeChild();
    const spec = test.spec([escaped], [child]);
    vi.spyOn(spec.archive, 'writeSummary').mockImplementation(() => {
      throw new Error('EBUSY: resource busy or locked, rename');
    });
    const rerun = rerunMutants(spec);
    child.close(0);
    const result = await rerun.finished;
    expect(result).toMatchObject({ missing: 1, stopped: false });
    expect(test.kept.run.log()).toContain('EBUSY: resource busy or locked, rename');
  });
});

// #673: the retry fixture cut after its last testStarted, as Infection's output ends when it crashes mid-run (the
// person's run: «Cannot rename … mutant.<hash>.infection.php … (code: 5)», exit 1). That mutant has no status.
const CRASHED = `${STREAM.slice(0, STREAM.indexOf('\n', STREAM.lastIndexOf('##teamcity[testStarted')) + 1)}In Filesystem.php line 324:\n  Cannot rename\n`;
const UNFINISHED = '7d7078e8b466ad45725dfc4b9efd8e0c';

describe('rerunMutants of a run that ended with mutants unfinished (#673)', () => {
  it('reruns an unfinished mutant by its ID and records its status', async () => {
    const test = await keptRun(CRASHED, 1);
    const unfinished = mutantOf(test.kept, UNFINISHED);
    expect(unfinished).toMatchObject({ finished: false });
    expect(unfinished.status).toBeUndefined();
    const child = new FakeChild();
    const rerun = rerunMutants(test.spec([unfinished], [child]));
    await new Promise((resolve) => setImmediate(resolve));
    expect(argument(test.spawned[1] ?? [], '--id')).toBe(UNFINISHED);

    child.stdout.write(rerunStream(unfinished, true));
    child.close(0);
    const result = await rerun.finished;

    expect(result).toMatchObject({ rerun: [unfinished], missing: 0, stopped: false });
    expect(unfinished).toMatchObject({ status: 'killed', finished: true });
    expect(unfinished.previousStatus).toBeUndefined();
  });

  it('leaves an unfinished mutant unfinished when the rerun does not report it', async () => {
    const test = await keptRun(CRASHED, 1);
    const unfinished = mutantOf(test.kept, UNFINISHED);
    const child = new FakeChild();
    const rerun = rerunMutants(test.spec([unfinished], [child]));
    child.close(0);
    const result = await rerun.finished;
    expect(result).toMatchObject({ rerun: [], missing: 1 });
    expect(unfinished).toMatchObject({ finished: false });
    expect(unfinished.status).toBeUndefined();
  });
});
