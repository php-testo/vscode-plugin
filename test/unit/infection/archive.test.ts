import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  fingerprintOf,
  INCOMPLETE_GRACE_MS,
  KEEP,
  MutationArchive,
  newRerunDir,
  newRunDir,
  readSummary,
  Recorder,
  STREAM_FILE,
  SUMMARY_FILE,
  TEXT_LOG,
  type MutationRunInfo,
} from '../../../src/testo/infection/archive';
import { MutationRun } from '../../../src/testo/infection/model';
import { MutationStream } from '../../../src/testo/infection/stream';

// The cases of testo-plugin `TestoMutationArchiveTest.kt`, on the archive layout of spec S9 criterion 26:
// `<run folder>/p<N>/infection/<ms>/`.
const STREAM = readFileSync('test/fixtures/infection/retry.teamcity.txt', 'utf8');
const TEXT = readFileSync('test/fixtures/infection/retry.mutations.log', 'utf8');
const HASH = '7fef23dae843ecb8be780d94655a9f77';
const MUTANT = `Infection\\Mutator\\Removal\\ReturnRemoval (${HASH})`;

const temporary: string[] = [];

afterEach(() => {
  for (const dir of temporary.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

function tempDir(): string {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'testo-archive-'));
  temporary.push(dir);
  return dir;
}

/** The infection folder of process 1 of a fresh Testo run folder; gives both. */
function testoRun(): { run: string; root: string } {
  const run = tempDir();
  return { run, root: path.join(run, 'p1', 'infection') };
}

function info(startedAt: number, overrides: Partial<MutationRunInfo> = {}): MutationRunInfo {
  return {
    title: 'retry',
    startedAt,
    finishedAt: startedAt + 1,
    exitCode: 0,
    stopped: false,
    rerunStopped: false,
    unconfirmedAt: 0,
    localPaths: new Map(),
    fingerprints: new Map(),
    ...overrides,
  };
}

/** Records the fixture run under [root] as a live run would, ended with exit code 0. */
function record(archive: MutationArchive, root: string, startedAt: number): string {
  const dir = newRunDir(root, startedAt);
  const run = new MutationRun();
  const recorder = new Recorder(dir);
  recorder.line('$ php vendor/bin/infection');
  const live = new MutationStream(run, { onLine: (line) => { recorder.line(line); } });
  for (let at = 0; at < STREAM.length; at += 50) {
    live.feed(STREAM.slice(at, at + 50), 'stdout');
  }
  live.flush();
  recorder.close();
  writeFileSync(path.join(dir, TEXT_LOG), TEXT);
  const localPaths = new Map(run.files.map((file) => [file.path, `D:/local${file.path}`]));
  archive.writeSummary(dir, run, info(startedAt, { localPaths }));
  return dir;
}

function rerun(dir: string, startedAt: number, lines: readonly string[]): string {
  const rerunDir = newRerunDir(dir, startedAt);
  const recorder = new Recorder(rerunDir);
  lines.forEach((line) => { recorder.line(line); });
  recorder.close();
  return rerunDir;
}

function names(dirs: readonly string[]): string[] {
  return dirs.map((dir) => path.basename(dir));
}

function temporaryFiles(dir: string): string[] {
  return readdirSync(dir).filter((name) => name.endsWith('.tmp'));
}

describe('MutationArchive (spec S9, criterion 26)', () => {
  it('reads a recorded run back as it finished', () => {
    const archive = new MutationArchive();
    const { root } = testoRun();
    const dir = record(archive, root, 1000);

    const [only] = archive.runs(root);
    const restored = only === undefined ? undefined : archive.load(only);

    expect(restored?.dir).toBe(dir);
    expect(restored?.info.exitCode).toBe(0);
    expect(restored?.info.startedAt).toBe(1000);
    expect(restored?.run.mutants).toHaveLength(19);
    expect(restored?.run.score().coveredMsi).toBe(94);
    expect(restored?.run.log().startsWith('$ php vendor/bin/infection\n')).toBe(true);
    expect(restored?.run.mutants.every((mutant) => mutant.original !== undefined && mutant.mutated !== undefined)).toBe(true);
    const file = restored?.run.files[0];
    expect(file === undefined ? undefined : restored?.info.localPaths.get(file.path)).toBe(`D:/local${file?.path ?? ''}`);
  });

  it('applies a rerun of one mutant in place when read back', () => {
    const archive = new MutationArchive();
    const { root } = testoRun();
    const dir = record(archive, root, 1000);
    rerun(dir, 2000, [
      `$ php vendor/bin/infection --id=${HASH}`,
      "##teamcity[testCount count='12']",
      `##teamcity[testStarted name='${MUTANT}' nodeId='a1' parentNodeId='f1']`,
      `##teamcity[testFinished name='${MUTANT}' nodeId='a1' duration='12']`,
    ]);

    const restored = archive.load(dir);
    const mutant = restored?.run.mutants.find((each) => each.hash === HASH);

    expect(mutant?.status).toBe('killed');
    expect(mutant?.previousStatus).toBe('escaped');
    expect(restored?.run.mutants).toHaveLength(19);
    expect(restored?.run.score().escaped).toBe(0);
    expect(restored?.run.mutants.every((each) => each.finished)).toBe(true);
  });

  it('names a rerun folder after its start, made unique when two start in one millisecond', () => {
    const { root } = testoRun();
    const dir = newRunDir(root, 1000);
    const first = rerun(dir, 2000, []);
    const second = newRerunDir(dir, 2000);

    expect(path.basename(first)).toBe('2000');
    expect(path.basename(second)).toBe('2001');
  });

  it('keeps a file fingerprint that tells an edit', () => {
    const archive = new MutationArchive();
    const { root } = testoRun();
    const source = path.join(tempDir(), 'A.php');
    writeFileSync(source, '<?php return 1;');
    const dir = newRunDir(root, 1000);
    new Recorder(dir).close();
    archive.writeSummary(dir, new MutationRun(), info(1000, { fingerprints: new Map([['/app/A.php', fingerprintOf(source) ?? '']]) }));

    const fingerprint = archive.load(dir)?.info.fingerprints.get('/app/A.php');

    // The SHA-256 of `<?php return 1;`, by `Get-FileHash -Algorithm SHA256`.
    expect(fingerprint).toBe('7c7d469346b3b53433366ea921417635cf27ca2bf6d0c3be82b413765f20d438');
    writeFileSync(source, '<?php return 2;');
    expect(fingerprintOf(source)).not.toBe(fingerprint);
    expect(fingerprintOf(path.join(root, 'missing.php'))).toBeUndefined();
  });

  it('scores each file whose mutants all finished, stamped when it was judged', () => {
    const archive = new MutationArchive({ now: () => 5000 });
    const { root } = testoRun();
    const dir = record(archive, root, 1000);
    const [file] = Object.keys(readSummary(dir)?.scores ?? {});
    expect(file).toBe('/app/plugin/retry/src/Interceptor/RetryPolicyRunInterceptor.php');
    expect(readSummary(dir)?.scores[file ?? '']).toEqual({ counts: { killed: 16, timedOut: 2, escaped: 1 }, at: 1000 });

    const restored = archive.load(dir);
    if (restored === undefined) {
      throw new Error('not loaded');
    }
    archive.writeSummary(dir, restored.run, restored.info);
    expect(readSummary(dir)?.scores[file ?? '']?.at).toBe(1000);
    archive.writeSummary(dir, restored.run, restored.info, new Set([file ?? '']));
    expect(readSummary(dir)?.scores[file ?? '']?.at).toBe(5000);
  });

  it('writes the summary fields a history row needs', () => {
    const archive = new MutationArchive();
    const { root } = testoRun();
    const dir = record(archive, root, 1000);

    const summary = readSummary(dir);

    expect(summary).toMatchObject({ title: 'retry', startedAt: 1000, finishedAt: 1001, exitCode: 0, stopped: false });
    // The fixture stream has no `testCount` line.
    expect(summary).toMatchObject({ expected: 0, mutants: 19, escaped: 1, msi: 94 });
  });

  it("stamps a run with no finish time with the archive's clock", () => {
    const archive = new MutationArchive({ now: () => 7000 });
    const { root } = testoRun();
    const dir = newRunDir(root, 1000);
    mkdirSync(dir, { recursive: true });
    const { finishedAt, ...unfinished } = info(1000);
    expect(finishedAt).toBe(1001);

    archive.writeSummary(dir, new MutationRun(), unfinished);

    expect(readSummary(dir)?.finishedAt).toBe(7000);
  });

  it('reads back a file score whose key is __proto__ as an own entry', () => {
    const archive = new MutationArchive();
    const { root } = testoRun();
    const dir = record(archive, root, 1000);
    const file = path.join(dir, SUMMARY_FILE);
    const summary = JSON.parse(readFileSync(file, 'utf8')) as Record<string, unknown>;
    writeFileSync(file, JSON.stringify(summary).replace('"scores":{', '"scores":{"__proto__":{"counts":{"killed":2},"at":5},'));

    const scores = readSummary(dir)?.scores ?? {};

    expect(Object.hasOwn(scores, '__proto__')).toBe(true);
    expect(Object.getOwnPropertyDescriptor(scores, '__proto__')?.value).toEqual({ counts: { killed: 2 }, at: 5 });
  });

  it('keeps a stopped rerun apart from the outcome of the run', () => {
    const archive = new MutationArchive();
    const { root } = testoRun();
    const dir = record(archive, root, 1000);
    const loaded = archive.load(dir);
    if (loaded === undefined) {
      throw new Error('not loaded');
    }
    archive.writeSummary(dir, loaded.run, { ...loaded.info, rerunStopped: true });

    const restored = archive.load(dir);
    expect(restored?.info.rerunStopped).toBe(true);
    expect(restored?.info.stopped).toBe(false);
    expect(restored?.info.exitCode).toBe(0);
  });

  it('reads a summary without the rerun flag with its original outcome', () => {
    const archive = new MutationArchive();
    const { root } = testoRun();
    const dir = record(archive, root, 1000);
    const file = path.join(dir, SUMMARY_FILE);
    writeFileSync(file, readFileSync(file, 'utf8').replace('"rerunStopped":false,', ''));

    const restored = archive.load(dir);
    expect(restored?.info.rerunStopped).toBe(false);
    expect(restored?.info.exitCode).toBe(0);
  });

  it('replaces the summary leaving no temporary file', () => {
    const archive = new MutationArchive();
    const { root } = testoRun();
    const dir = record(archive, root, 1000);
    const loaded = archive.load(dir);
    if (loaded === undefined) {
      throw new Error('not loaded');
    }
    for (let times = 0; times < 5; times++) {
      archive.writeSummary(dir, loaded.run, { ...loaded.info, failureReason: 'transport lost', unconfirmedReason: 'transport lost' });
      expect(readSummary(dir)?.unconfirmedReason).toBe('transport lost');
      expect(temporaryFiles(dir)).toEqual([]);
    }
  });

  it('keeps the newest runs per process; a folder without a summary is no run', () => {
    const archive = new MutationArchive();
    const { root } = testoRun();
    [1, 2, 3].forEach((at) => record(archive, root, at));
    const stale = newRunDir(root, 4);
    mkdirSync(stale, { recursive: true });

    expect(names(archive.runs(root))).toEqual(['1', '2', '3']);
    archive.prune(root, 2);

    expect(names(archive.runs(root))).toEqual(['2', '3']);
    expect(existsSync(stale)).toBe(false);
  });

  // Spec S15, criterion 7: the prune a finished run ends with (`launch.ts:236-240`) takes the sixth newest away.
  it('keeps five runs of a process by default: a sixth prunes the oldest', () => {
    const archive = new MutationArchive();
    const { root } = testoRun();
    [1, 2, 3, 4, 5, 6].forEach((at) => record(archive, root, at));

    archive.prune(root);

    expect(names(archive.runs(root))).toEqual(['2', '3', '4', '5', '6']);
    expect(existsSync(newRunDir(root, 1))).toBe(false);
  });

  it('gives a failed run no place of the oldest kept one', () => {
    const archive = new MutationArchive();
    const { root } = testoRun();
    const good = Array.from({ length: KEEP }, (_, index) => record(archive, root, index + 1));
    const failed = newRunDir(root, 100);
    const recorder = new Recorder(failed);
    recorder.line('$ php vendor/bin/infection');
    recorder.close();
    const marked = record(archive, root, 200);
    const lease = archive.protectInputs(marked);
    archive.discard(marked);
    release(lease);

    archive.prune(root);

    expect(archive.runs(root)).toEqual(good);
    expect(existsSync(failed)).toBe(false);
    expect(existsSync(marked)).toBe(false);
  });

  it('takes a discarded run out of the list at once, and its folder once no process reads its inputs', () => {
    const archive = new MutationArchive();
    const { root } = testoRun();
    const kept = record(archive, root, 1);
    const failed = record(archive, root, 2);

    const lease = archive.protectInputs(failed);
    archive.discard(failed);
    release(lease);
    expect(existsSync(failed)).toBe(true);
    expect(archive.runs(root)).toEqual([kept]);
    expect(archive.unconfirmedRun(root)).toBeUndefined();

    archive.discard(failed);
    expect(existsSync(failed)).toBe(false);
    expect(archive.runs(root)).toEqual([kept]);
  });

  it('does not replay a discarded rerun', () => {
    const archive = new MutationArchive();
    const { root } = testoRun();
    const dir = record(archive, root, 1000);
    const rerunDir = rerun(dir, 2000, [
      `##teamcity[testStarted name='${MUTANT}' nodeId='a1' parentNodeId='f1']`,
      `##teamcity[testFinished name='${MUTANT}' nodeId='a1' duration='12']`,
    ]);
    const lease = archive.protectInputs(rerunDir);
    archive.discard(rerunDir);
    release(lease);

    const mutant = archive.load(dir)?.run.mutants.find((each) => each.hash === HASH);
    expect(mutant?.status).toBe('escaped');
    expect(mutant?.previousStatus).toBeUndefined();
  });
});

describe('MutationArchive: an unconfirmed stop (spec S9, criterion 9)', () => {
  it('blocks nothing after a reload and keeps its inputs for the grace period', () => {
    let now = 100_000_000;
    const archive = new MutationArchive({ now: () => now });
    const { root } = testoRun();
    const dir = record(archive, root, 1000);
    const loaded = archive.load(dir);
    if (loaded === undefined) {
      throw new Error('not loaded');
    }
    const unconfirmed = { ...loaded.info, finishedAt: now, exitCode: null, failureReason: 'transport lost', unconfirmedReason: 'transport lost' };
    archive.writeSummary(dir, loaded.run, unconfirmed);

    expect(archive.load(dir)?.info.failureReason).toBe('transport lost');
    expect(archive.unconfirmedRun(root)?.dir).toBe(dir);
    expect(archive.unconfirmedRun(root)?.reason).toBe('transport lost');
    archive.prune(root, 0);
    expect(existsSync(dir)).toBe(true);

    now += INCOMPLETE_GRACE_MS + 1;
    expect(archive.unconfirmedRun(root)).toBeUndefined();
    archive.prune(root, 0);
    expect(existsSync(dir)).toBe(false);
  });

  it('times an unconfirmed rerun stop from the stop, not from when the run finished', () => {
    const now = 100_000_000;
    const archive = new MutationArchive({ now: () => now });
    const { root } = testoRun();
    const dir = record(archive, root, 1000);
    const loaded = archive.load(dir);
    if (loaded === undefined) {
      throw new Error('not loaded');
    }
    archive.writeSummary(dir, loaded.run, {
      ...loaded.info,
      finishedAt: now - INCOMPLETE_GRACE_MS - 1,
      unconfirmedReason: 'transport lost',
      unconfirmedAt: now,
    });

    expect(archive.load(dir)?.info.unconfirmedAt).toBe(now);
    expect(archive.unconfirmedRun(root)?.dir).toBe(dir);
    archive.prune(root, 0);
    expect(existsSync(dir)).toBe(true);
  });

  it('falls back to when the run finished for a summary without the unconfirmed time', () => {
    const now = 100_000_000;
    const archive = new MutationArchive({ now: () => now });
    const { root } = testoRun();
    const dir = record(archive, root, 1000);
    const loaded = archive.load(dir);
    if (loaded === undefined) {
      throw new Error('not loaded');
    }
    archive.writeSummary(dir, loaded.run, {
      ...loaded.info,
      finishedAt: now - INCOMPLETE_GRACE_MS - 1,
      unconfirmedReason: 'transport lost',
      unconfirmedAt: now,
    });
    const file = path.join(dir, SUMMARY_FILE);
    const legacy = readFileSync(file, 'utf8').replace(/"unconfirmedAt":\d+,/, '');
    expect(legacy).not.toContain('unconfirmedAt');
    writeFileSync(file, legacy);

    expect(archive.unconfirmedRun(root)).toBeUndefined();
    archive.prune(root, 0);
    expect(existsSync(dir)).toBe(false);
  });

  it('keeps the failed observation of a late confirmed stop after a reload', () => {
    const archive = new MutationArchive();
    const { root } = testoRun();
    const dir = record(archive, root, 1000);
    const loaded = archive.load(dir);
    if (loaded === undefined) {
      throw new Error('not loaded');
    }
    archive.writeSummary(dir, loaded.run, { ...loaded.info, finishedAt: 2000, exitCode: null, failureReason: 'transport lost' });

    expect(archive.load(dir)?.info.failureReason).toBe('transport lost');
    expect(archive.unconfirmedRun(root)).toBeUndefined();
  });
});

describe('MutationArchive: deleting a Testo run (spec S9, criterion 27)', () => {
  it('fails closed for a fresh run with an unreadable or missing summary', () => {
    const now = 100_000_000;
    for (const content of ['', '{', '{}', undefined]) {
      const archive = new MutationArchive({ now: () => now });
      const { run, root } = testoRun();
      const dir = newRunDir(root, now);
      mkdirSync(path.join(dir, 'coverage'), { recursive: true });
      const input = path.join(dir, 'coverage', 'junit.xml');
      writeFileSync(input, 'input');
      if (content !== undefined) {
        writeFileSync(path.join(dir, SUMMARY_FILE), content);
      }
      archive.prune(root, 0);
      expect(existsSync(input)).toBe(true);
      expect(archive.deleteRunIfSafe(run)).toBe(false);
      expect(existsSync(input)).toBe(true);
    }
  });

  it('stops holding its Testo run after the grace period when a run has no finished summary', () => {
    const now = 100_000_000;
    for (const content of ['', '{', '{}', undefined]) {
      const archive = new MutationArchive({ now: () => now });
      const { run, root } = testoRun();
      const dir = newRunDir(root, 1000);
      mkdirSync(dir, { recursive: true });
      writeFileSync(path.join(dir, STREAM_FILE), '$ php vendor/bin/infection');
      if (content !== undefined) {
        writeFileSync(path.join(dir, SUMMARY_FILE), content);
      }
      expect(archive.deleteRunIfSafe(run)).toBe(true);
      expect(existsSync(run)).toBe(false);
    }
  });

  it('keeps an archive while any lease on its inputs is held', () => {
    const archive = new MutationArchive();
    const { run, root } = testoRun();
    const dir = record(archive, root, 1000);
    const rerunDir = path.join(dir, 'reruns', '2000');
    mkdirSync(path.join(rerunDir, 'coverage'), { recursive: true });
    const input = path.join(rerunDir, 'coverage', 'junit.xml');
    writeFileSync(input, 'input');
    const first = archive.protectInputs(rerunDir);
    const second = archive.protectInputs(rerunDir);

    archive.prune(root, 0);
    expect(archive.deleteRunIfSafe(run)).toBe(false);
    release(first);
    release(first);
    expect(archive.deleteRunIfSafe(run)).toBe(false);
    expect(existsSync(input)).toBe(true);
    release(second);

    expect(archive.deleteRunIfSafe(run)).toBe(true);
    expect(existsSync(run)).toBe(false);
  });

  it('refuses new inputs of a run claimed for deletion and deletes it once', () => {
    const archive = new MutationArchive();
    const { run, root } = testoRun();
    const dir = record(archive, root, 1000);

    expect(archive.claimForDeletion(run)).toBe(true);
    expect(archive.claimForDeletion(run)).toBe(false);
    expect(archive.deleteRunIfSafe(run)).toBe(false);
    expect(archive.protectInputs(path.join(dir, 'reruns', '2000'))).toEqual({ refused: 'This Testo run is being deleted from the run history.' });
    expect(readSummary(dir)).toBeDefined();

    archive.deleteClaimed(run);
    expect(existsSync(run)).toBe(false);
    record(archive, root, 2000);
    release(archive.protectInputs(path.join(root, '2000')));
    expect(archive.deleteRunIfSafe(run)).toBe(true);
  });

  it('writes no summary into a run claimed for deletion', () => {
    const archive = new MutationArchive();
    const { run, root } = testoRun();
    const dir = record(archive, root, 1000);
    const loaded = archive.load(dir);
    if (loaded === undefined) {
      throw new Error('not loaded');
    }
    const summary = path.join(dir, SUMMARY_FILE);

    expect(archive.claimForDeletion(run)).toBe(true);
    rmSync(summary);
    archive.writeSummary(dir, loaded.run, loaded.info);
    expect(existsSync(summary)).toBe(false);
    expect(temporaryFiles(dir)).toEqual([]);

    archive.deleteClaimed(run);
    archive.writeSummary(dir, loaded.run, loaded.info);
    expect(existsSync(run)).toBe(false);
  });

  it('keeps a Testo run whose inputs were leased before the mutation folder exists', () => {
    const archive = new MutationArchive();
    const { run, root } = testoRun();
    record(archive, root, 1000);
    const dir = newRunDir(root, 2000);

    const lease = archive.protectRunInputs(run, dir);
    expect(existsSync(dir)).toBe(false);
    expect(archive.claimForDeletion(run)).toBe(false);
    release(lease);

    expect(archive.claimForDeletion(run)).toBe(true);
    archive.deleteClaimed(run);
    expect(existsSync(run)).toBe(false);
  });

  it('refuses the inputs of a Testo run already deleted', () => {
    const archive = new MutationArchive();
    const run = path.join(tempDir(), 'deleted');

    expect(archive.protectRunInputs(run, newRunDir(path.join(run, 'p1', 'infection'), 1000))).toEqual({
      refused: 'This Testo run is being deleted from the run history.',
    });
    expect(existsSync(run)).toBe(false);
  });

  it('keeps the Testo run while a lease covers preparation before the first summary', () => {
    const archive = new MutationArchive();
    const { run, root } = testoRun();
    mkdirSync(run, { recursive: true });
    const lease = archive.protectInputs(path.join(root, '1000'));

    expect(archive.deleteRunIfSafe(run)).toBe(false);
    expect(existsSync(run)).toBe(true);
    release(lease);
    expect(archive.deleteRunIfSafe(run)).toBe(true);
  });

  it('lets a discarded run left behind no longer hold its Testo run', () => {
    const now = 100_000_000;
    const archive = new MutationArchive({ now: () => now });
    const { run, root } = testoRun();
    const failed = newRunDir(root, now);
    const recorder = new Recorder(failed);
    recorder.line('$ php vendor/bin/infection');
    recorder.close();
    expect(archive.claimForDeletion(run)).toBe(false);

    const lease = archive.protectInputs(failed);
    archive.discard(failed);
    expect(archive.deleteRunIfSafe(run)).toBe(false);
    release(lease);

    expect(archive.deleteRunIfSafe(run)).toBe(true);
    expect(existsSync(run)).toBe(false);
  });

  it('looks at the mutation runs of every process of the Testo run', () => {
    const now = 100_000_000;
    const archive = new MutationArchive({ now: () => now });
    const { run } = testoRun();
    const second = newRunDir(path.join(run, 'p2', 'infection'), now);
    mkdirSync(second, { recursive: true });

    expect(archive.claimForDeletion(run)).toBe(false);
    expect(archive.busy(run)).toBe(true);
  });
});

function release(lease: ReturnType<MutationArchive['protectInputs']>): void {
  if ('refused' in lease) {
    throw new Error(lease.refused);
  }
  lease.release();
}
