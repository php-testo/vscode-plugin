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

  it('shows the run in progress on a second start (criterion 5)', () => {
    expect(mutationStart(request({ busy: true }))).toEqual({ kind: 'showLive' });
  });

  it('tells why a failed run is not mutated, titled with its label (criterion 3, B:175-178)', () => {
    const failed = manifest({ processes: [{ folder: 'ws', cwd: '/ws', command: [], exitCode: 1 }] });
    expect(mutationStart(request({ manifest: failed }))).toEqual({
      kind: 'notice',
      severity: 'info',
      text: 'Mutation testing: MathTest. Mutation testing needs a run whose tests all passed.',
    });
  });

  it('shows nothing after a cancelled run of the Mutation profile, and the hint after a cancelled run on «Mutate»', () => {
    const cancelled = manifest({ cancelled: true });
    expect(mutationStart(request({ manifest: cancelled, afterProfileRun: true }))).toEqual({ kind: 'silent' });
    expect(mutationStart(request({ manifest: cancelled }))).toMatchObject({ kind: 'notice', severity: 'info' });
  });

  it('names the paths it tried when Infection is not installed (criterion 4, B:179)', () => {
    const noInfection = (file: string): boolean => ALL_FILES.has(file) && !file.endsWith('infection');
    expect(mutationStart(request({ isFile: noInfection }))).toEqual({
      kind: 'notice',
      severity: 'error',
      text:
        'Infection is not installed where Testo looks for it:\n/ws/vendor/bin/infection\n/ws/tools/infection/vendor/bin/infection\n' +
        '/ws/infection.phar\n/ws/tools/infection.phar\nInstall it with: composer require --dev infection/infection testo/bridge-infection',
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
});
