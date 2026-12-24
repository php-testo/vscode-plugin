import * as path from 'node:path';
import { describe, expect, it } from 'vitest';
import { mutationOptionsTarget } from '../../../src/testo/infection/optionsTarget';
import type { ListedRun } from '../../../src/testo/runFolders';
import { startManifest, type RunManifest } from '../../../src/testo/runManifest';

// Spec S11 criterion 23: «Mutation Options…» opens the form at the Mutation section of the shown run's folder
// defaults: the workspace folder of the Testo process the mutation run mutated, else criterion 11's folder.
const RUNS = path.join(path.sep, 'storage', 'runs');
const folders = [
  { name: 'app', uri: 'file:///work/app' },
  { name: 'lib', uri: 'file:///work/lib' },
];

function listed(id: string, processFolders: readonly string[]): ListedRun {
  const started = startManifest({ profile: 'mutation', folders: ['/work/app', '/work/lib'], label: 'All tests', startedAt: 1, request: 'all', versions: { extension: '0.0.1' } });
  const manifest: RunManifest = {
    ...started,
    processes: processFolders.map((folder) => ({ folder, cwd: `/work/${folder}`, command: ['vendor/bin/testo'], exitCode: 0 })),
    counts: {},
    reports: [],
    cancelled: false,
    endedAt: 2,
  };
  return { id, path: path.join(RUNS, id), manifest };
}

const history = [listed('1700000000000', ['app']), listed('1700000000001', ['app', 'lib'])];

describe('mutationOptionsTarget (S11 criterion 23)', () => {
  it("opens the Mutation section of the folder of the process the shown run mutated", () => {
    const dir = path.join(RUNS, '1700000000001', 'p1', 'infection', '1700000000500');
    expect(mutationOptionsTarget(dir, history, folders, 'file:///work/app')).toEqual({ folder: 'file:///work/lib', section: 'Mutation' });
  });

  it('finds the process of a rerun the same way', () => {
    const dir = path.join(RUNS, '1700000000001', 'p0', 'infection', '1700000000500', 'reruns', '1700000000900');
    expect(mutationOptionsTarget(dir, history, folders, 'file:///work/lib')).toEqual({ folder: 'file:///work/app', section: 'Mutation' });
  });

  it("falls back to the given folder when no run is shown, its Testo run left the history, or its folder left the workspace", () => {
    const gone = path.join(RUNS, '1600000000000', 'p0', 'infection', '1');
    const renamed = [{ name: 'other', uri: 'file:///work/other' }];
    const shown = path.join(RUNS, '1700000000000', 'p0', 'infection', '1');
    expect(mutationOptionsTarget(undefined, history, folders, 'file:///work/lib')).toEqual({ folder: 'file:///work/lib', section: 'Mutation' });
    expect(mutationOptionsTarget(gone, history, folders, 'file:///work/lib')).toEqual({ folder: 'file:///work/lib', section: 'Mutation' });
    expect(mutationOptionsTarget(shown, history, renamed, 'file:///work/other')).toEqual({ folder: 'file:///work/other', section: 'Mutation' });
  });

  it('opens the named profile the shown run recorded while the settings still have it (criterion 24)', () => {
    const run = listed('1700000000002', ['lib']);
    const named: ListedRun = { ...run, manifest: { ...run.manifest, profileName: 'Db' } };
    const dir = path.join(RUNS, '1700000000002', 'p0', 'infection', '1');
    expect(mutationOptionsTarget(dir, [named], folders, 'file:///work/app', ['Db'])).toEqual({ profile: 'Db', section: 'Mutation' });
    expect(mutationOptionsTarget(dir, [named], folders, 'file:///work/app', ['Api'])).toEqual({ folder: 'file:///work/lib', section: 'Mutation' });
  });

  it('does not take a run whose id only starts like the shown run folder', () => {
    const dir = path.join(RUNS, '17000000000012', 'p0', 'infection', '1');
    const prefixed = [listed('1700000000001', ['lib']), listed('17000000000012', ['app'])];
    expect(mutationOptionsTarget(dir, prefixed, folders, 'file:///work/lib')).toEqual({ folder: 'file:///work/app', section: 'Mutation' });
  });
});
