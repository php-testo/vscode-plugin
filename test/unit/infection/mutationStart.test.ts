import * as path from 'node:path';
import { describe, expect, it } from 'vitest';
import { LiveMutationRuns, mutationStart, type StartRequest } from '../../../src/testo/infection/mutationStart';
import type { RunManifest } from '../../../src/testo/runManifest';

const RUN = path.join('/ws', '.testo', 'runs', '1700');
const P0 = path.join(RUN, 'p0');

function manifest(overrides: Partial<RunManifest> = {}): RunManifest {
  return {
    format: 1,
    profile: 'mutation',
    folders: ['/ws'],
    label: 'MathTest',
    startedAt: 1,
    request: 'all',
    versions: { extension: '0.1.0' },
    retention: 'auto',
    processes: [{ folder: 'ws', cwd: '/ws', command: ['php', 'vendor/bin/testo'], exitCode: 0 }],
    counts: { passed: 1 },
    reports: [],
    cancelled: false,
    endedAt: 2,
    ...overrides,
  };
}

const ALL_FILES = new Set([path.join(P0, 'coverage-xml', 'index.xml'), path.join(P0, 'junit.xml'), '/ws/vendor/bin/infection']);

function request(overrides: Partial<StartRequest> = {}): StartRequest {
  return {
    manifest: manifest(),
    runFolder: RUN,
    processIndex: 0,
    testoExecutable: '/ws/vendor/bin/testo',
    cwd: '/ws',
    busy: false,
    afterProfileRun: false,
    isFile: (file) => ALL_FILES.has(file),
    ...overrides,
  };
}

describe('mutationStart (spec S9, criteria 3–5)', () => {
  it('starts Infection found next to Testo with the process reports and working directory', () => {
    expect(mutationStart(request())).toEqual({
      kind: 'start',
      reports: { coverageXml: path.join(P0, 'coverage-xml'), junit: path.join(P0, 'junit.xml') },
      infection: '/ws/vendor/bin/infection',
      cwd: '/ws',
    });
  });

  it('refuses a run recorded in another directory than this workspace runs in, as an imported run may be', () => {
    const foreign = manifest({ processes: [{ folder: 'ws', cwd: '/home/colleague/app', command: [], exitCode: 0 }] });
    expect(mutationStart(request({ manifest: foreign }))).toEqual({
      kind: 'notice',
      severity: 'error',
      text: 'Mutation testing: MathTest. The run was made in /home/colleague/app, and Testo runs in /ws here. Run the tests here first.',
      actions: [],
    });
  });

  it('refuses when the workspace folder of the run is not open', () => {
    expect(mutationStart(request({ cwd: undefined }))).toMatchObject({ kind: 'notice', severity: 'error' });
  });

  it('takes a recorded Windows directory that differs from this one only in case and slashes', () => {
    const windows = manifest({ processes: [{ folder: 'ws', cwd: 'D:\\Git\\App', command: [], exitCode: 0 }] });
    const files = (file: string): boolean => ALL_FILES.has(file) || file === path.join('d:/git/app', 'vendor/bin/infection');
    expect(mutationStart(request({ manifest: windows, cwd: 'd:/git/app/', isFile: files }))).toMatchObject({ kind: 'start', cwd: 'd:/git/app/' });
  });

  it('shows the run in progress on a second start (criterion 5)', () => {
    expect(mutationStart(request({ busy: true }))).toEqual({ kind: 'showLive' });
  });

  // #646 c: the recorded preset's refusal (S14 criteria 5, 6) comes after the run in progress, before the readiness.
  it('shows the run in progress also when the recorded preset now refuses, and the refusal otherwise', () => {
    const refusal = 'Testo: preset «Docker» runs PHP in Docker, which mutation testing does not support.';
    expect(mutationStart(request({ busy: true, refusal }))).toEqual({ kind: 'showLive' });
    expect(mutationStart(request({ refusal }))).toEqual({ kind: 'notice', severity: 'error', text: refusal, actions: [] });
  });

  it('warns why a failed run is not mutated, titled with its label, and offers a rerun and the setup (criterion 3, B:175-178; S13 criterion 16)', () => {
    const failed = manifest({ processes: [{ folder: 'ws', cwd: '/ws', command: [], exitCode: 1 }] });
    expect(mutationStart(request({ manifest: failed }))).toEqual({
      kind: 'notice',
      severity: 'warning',
      text: 'Mutation testing: MathTest. Mutation testing needs a run whose tests all passed.',
      actions: ['rerunWithMutation', 'checkSetup'],
    });
  });

  it('shows nothing after a cancelled run of the Mutation profile, and the hint after a cancelled run on «Mutate»', () => {
    const cancelled = manifest({ cancelled: true });
    expect(mutationStart(request({ manifest: cancelled, afterProfileRun: true }))).toEqual({ kind: 'silent' });
    expect(mutationStart(request({ manifest: cancelled }))).toMatchObject({ kind: 'notice', severity: 'warning' });
  });

  it('names the paths it tried when Infection is not installed, and offers the setup (criterion 4, B:179; #622)', () => {
    const noInfection = (file: string): boolean => ALL_FILES.has(file) && !file.endsWith('infection');
    expect(mutationStart(request({ isFile: noInfection }))).toEqual({
      kind: 'notice',
      severity: 'error',
      text:
        'Infection is not installed where Testo looks for it:\n/ws/vendor/bin/infection\n/ws/tools/infection/vendor/bin/infection\n' +
        '/ws/infection.phar\n/ws/tools/infection.phar\nInstall it with: composer require --dev infection/infection testo/bridge-infection',
      actions: ['checkSetup'],
    });
  });
});

describe('LiveMutationRuns (criterion 5)', () => {
  it('holds a run of a process until its end settles', async () => {
    const runs = new LiveMutationRuns<string>();
    let finish: () => void = () => undefined;
    const finished = new Promise<void>((resolve) => { finish = resolve; });
    runs.add(RUN, 0, 'live', finished);
    expect(runs.get(RUN, 0)).toBe('live');
    expect(runs.get(RUN, 1)).toBeUndefined();
    finish();
    await finished;
    await Promise.resolve();
    expect(runs.get(RUN, 0)).toBeUndefined();
  });

  it('holds a process from the reservation before the first await, so a second start sees it busy (review finding 5)', () => {
    const runs = new LiveMutationRuns<string>();
    expect(runs.reserve(RUN, 0)).toBe(true);
    expect(runs.busy(RUN, 0)).toBe(true);
    expect(runs.reserve(RUN, 0)).toBe(false);
    expect(runs.get(RUN, 0)).toBeUndefined();
    runs.add(RUN, 0, 'live', new Promise<void>(() => undefined));
    expect(runs.reserve(RUN, 0)).toBe(false);
    expect(runs.get(RUN, 0)).toBe('live');
  });

  it('tells each change of what is busy, for the Mutate menus (criterion 2)', async () => {
    const runs = new LiveMutationRuns<string>();
    const busy: boolean[] = [];
    runs.onChange = () => { busy.push(runs.busy(RUN, 0)); };
    runs.reserve(RUN, 0);
    runs.reserve(RUN, 0);
    runs.unreserve(RUN, 0);
    let finish: () => void = () => undefined;
    const finished = new Promise<void>((resolve) => { finish = resolve; });
    runs.reserve(RUN, 0);
    runs.add(RUN, 0, 'live', finished);
    finish();
    await finished;
    await Promise.resolve();
    expect(busy).toEqual([true, false, true, true, false]);
  });

  it('frees a reservation whose start ended without a run', () => {
    const runs = new LiveMutationRuns<string>();
    runs.reserve(RUN, 0);
    runs.unreserve(RUN, 0);
    expect(runs.busy(RUN, 0)).toBe(false);
    expect(runs.reserve(RUN, 0)).toBe(true);
  });
});

// #673: two mutation runs of one project collided on Windows: Infection 0.35.16 keeps its mutant files in one temporary
// directory per project (`ConfigurationFactory.php:284-297`, no --tmp-dir option), and the second run crashed the first
// with «Cannot rename … mutant.<hash>.infection.php … (code: 5)». Lead's decision: refuse the second, show the first.
describe('a second mutation run of a workspace folder (#673)', () => {
  const OTHER = path.join('/ws', '.testo', 'runs', '1800');

  it('is refused while another mutation run holds the folder, and the run of the process itself is shown first', () => {
    expect(mutationStart(request({ folderBusy: true }))).toEqual({
      kind: 'folderBusy',
      text: 'Mutation testing: MathTest. Mutation testing is already running in /ws, and a second run there would break it: Infection keeps its temporary files per project. Start again when it ends.',
    });
    expect(mutationStart(request({ busy: true, folderBusy: true }))).toEqual({ kind: 'showLive' });
  });

  it('holds the folder from its claim to the end of its run; another run of it, in any spelling, gets the holder', async () => {
    const runs = new LiveMutationRuns<string>();
    runs.reserve(RUN, 0);
    expect(runs.claimFolder(RUN, 0, 'D:\\Git\\App')).toBeUndefined();
    runs.reserve(OTHER, 0);
    expect(runs.claimFolder(OTHER, 0, 'd:/git/app/')).toEqual({ runFolder: RUN, index: 0 });
    expect(runs.claimFolder(RUN, 0, 'D:\\Git\\App'), 'the holder may claim it again').toBeUndefined();
    runs.unreserve(OTHER, 0);

    let finish: () => void = () => undefined;
    const finished = new Promise<void>((resolve) => { finish = resolve; });
    runs.add(RUN, 0, 'live', finished);
    runs.unreserve(RUN, 0);
    runs.reserve(OTHER, 0);
    expect(runs.claimFolder(OTHER, 0, 'd:/git/app')).toEqual({ runFolder: RUN, index: 0 });
    runs.unreserve(OTHER, 0);

    finish();
    await finished;
    await Promise.resolve();
    runs.reserve(OTHER, 0);
    expect(runs.claimFolder(OTHER, 0, 'd:/git/app')).toBeUndefined();
  });

  it('holds the folder past the run\'s end until its process is gone, and a later run of the process keeps its own claim', async () => {
    const runs = new LiveMutationRuns<string>();
    let finish: () => void = () => undefined;
    let gone: () => void = () => undefined;
    const finished = new Promise<void>((resolve) => { finish = resolve; });
    const released = new Promise<void>((resolve) => { gone = resolve; });
    runs.reserve(RUN, 0);
    runs.claimFolder(RUN, 0, '/ws');
    runs.add(RUN, 0, 'first', finished, released);
    finish();
    await finished;
    await Promise.resolve();
    expect(runs.busy(RUN, 0), 'the process may start again, with the lingering warning').toBe(false);
    runs.reserve(OTHER, 0);
    expect(runs.claimFolder(OTHER, 0, '/ws'), 'another run waits for the process').toEqual({ runFolder: RUN, index: 0 });
    runs.unreserve(OTHER, 0);

    runs.reserve(RUN, 0);
    expect(runs.claimFolder(RUN, 0, '/ws')).toBeUndefined();
    runs.add(RUN, 0, 'second', new Promise<void>(() => undefined), new Promise<void>(() => undefined));
    gone();
    await released;
    await Promise.resolve();
    runs.reserve(OTHER, 0);
    expect(runs.claimFolder(OTHER, 0, '/ws'), 'the second run still holds it').toEqual({ runFolder: RUN, index: 0 });
  });

  it('frees the folder of a start that ended without a run', () => {
    const runs = new LiveMutationRuns<string>();
    runs.reserve(RUN, 0);
    runs.claimFolder(RUN, 0, '/ws');
    runs.unreserve(RUN, 0);
    runs.reserve(OTHER, 0);
    expect(runs.claimFolder(OTHER, 0, '/ws')).toBeUndefined();
  });
});
