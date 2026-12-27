import { describe, expect, it } from 'vitest';
import {
  foreignItems,
  holdsPreset,
  LatestReads,
  presetOfFile,
  profileChanges,
  readPresetFolder,
  skippedPresetPath,
  WarnedOnce,
} from '../../../src/testo/runPresets/presetFiles';
import { activeWithFiles } from '../../../src/testo/runPresets/activePreset';

const CONTEXT = { folder: '/app', home: '/home/me' };

const PRESET = `<component name="ProjectRunConfigurationManager">
  <configuration default="false" name="Unit" type="TestoRunConfiguration">
    <method v="2" />
  </configuration>
</component>
`;

describe('skippedPresetPath (S14 criterion 1)', () => {
  it('skips a preset file under vendor or node_modules, at any depth', () => {
    expect(skippedPresetPath('vendor/acme/lib/.run/Unit.run.xml')).toBe(true);
    expect(skippedPresetPath('tools/node_modules/x/.run/Unit.run.xml')).toBe(true);
  });

  it('keeps one whose folder only starts with those names', () => {
    expect(skippedPresetPath('.run/Unit.run.xml')).toBe(false);
    expect(skippedPresetPath('vendors/.run/Unit.run.xml')).toBe(false);
  });

  // #646 e: a created folder is looked at only outside them; on Windows its relative path has backslashes.
  it('skips a created folder under vendor or node_modules, or the folder itself, also with backslashes', () => {
    expect(skippedPresetPath('vendor')).toBe(true);
    expect(skippedPresetPath('vendor\\acme\\lib')).toBe(true);
    expect(skippedPresetPath('tools\\node_modules\\x')).toBe(true);
    expect(skippedPresetPath('config\\.run')).toBe(false);
  });
});

describe('presetOfFile (S14 criteria 1, 2)', () => {
  it('reads a Testo configuration as a preset of its folder', () => {
    expect(presetOfFile('.run/Unit.run.xml', PRESET, CONTEXT)).toMatchObject({ preset: { name: 'Unit', relativePath: '.run/Unit.run.xml', folder: '/app' } });
  });

  it('warns about a file that is no run configuration, naming it and why', () => {
    const read = presetOfFile('.run/Broken.run.xml', '<component><configuration', CONTEXT);

    expect(read).toHaveProperty('warning');
    expect((read as { warning: string }).warning).toMatch(/^Testo: \.run\/Broken\.run\.xml is not a run configuration: ./);
  });

  it('gives nothing for a configuration of another type', () => {
    expect(presetOfFile('.run/Tests.run.xml', '<component name="ProjectRunConfigurationManager"><configuration name="Tests" type="PHPUnitRunConfigurationType" /></component>', CONTEXT)).toBeUndefined();
  });
});

describe('WarnedOnce (S14 criterion 2)', () => {
  it('warns once per file and content, again once the content changed', () => {
    const warned = new WarnedOnce();

    expect(warned.first('/app/.run/B.run.xml', '<a')).toBe(true);
    expect(warned.first('/app/.run/B.run.xml', '<a')).toBe(false);
    expect(warned.first('/app/.run/B.run.xml', '<ab')).toBe(true);
    expect(warned.first('/app/.run/C.run.xml', '<a')).toBe(true);
  });
});

describe('LatestReads (S14 criterion 1)', () => {
  it('keeps only the result of the read of a folder that started last', () => {
    const reads = new LatestReads();
    const older = reads.start('/app');
    const newer = reads.start('/app');
    const other = reads.start('/lib');

    expect(reads.isLatest('/app', older)).toBe(false);
    expect(reads.isLatest('/app', newer)).toBe(true);
    expect(reads.isLatest('/lib', other)).toBe(true);
  });

  // #788: Save As and Delete await a read of the folder, which a watcher's read started meanwhile outdates; the
  // outdated read keeps nothing, so its caller must wait for the newer one to see the file it wrote or deleted.
  function deferred(): { readonly promise: Promise<void>; readonly resolve: () => void } {
    let resolve = (): void => undefined;
    const promise = new Promise<void>((done) => {
      resolve = done;
    });
    return { promise, resolve };
  }

  /** Whether [promise] has settled once pending callbacks have run. */
  async function isSettled(promise: Promise<void>): Promise<boolean> {
    let settled = false;
    void promise.then(() => {
      settled = true;
    });
    await new Promise((resolve) => setTimeout(resolve, 0));
    return settled;
  }

  it('settles a read only once every read of the folder started before it ended has ended too', async () => {
    const reads = new LatestReads();
    const older = deferred();
    const newer = deferred();
    const olderSettled = reads.settled('/app', older.promise);
    const newerSettled = reads.settled('/app', newer.promise);

    older.resolve();
    expect(await isSettled(olderSettled)).toBe(false);

    newer.resolve();
    expect(await isSettled(olderSettled)).toBe(true);
    expect(await isSettled(newerSettled)).toBe(true);
  });

  it('does not wait for a read of another folder', async () => {
    const reads = new LatestReads();
    const app = deferred();
    const lib = deferred();
    const appSettled = reads.settled('/app', app.promise);
    void reads.settled('/lib', lib.promise);

    app.resolve();
    expect(await isSettled(appSettled)).toBe(true);
  });
});

describe('holdsPreset (S14 criterion 1)', () => {
  const presets = [{ folder: 'D:\\app', relativePath: '.run/Unit.run.xml' }];

  it('says a deleted folder held a preset file below it', () => {
    expect(holdsPreset('D:\\app\\.run', presets)).toBe(true);
  });

  it('says a deleted sibling whose name only starts the same held none', () => {
    expect(holdsPreset('D:\\app\\.ru', presets)).toBe(false);
    expect(holdsPreset('D:\\other', presets)).toBe(false);
  });
});

describe('profileChanges (S14 criterion 7)', () => {
  it('drops the profiles of labels gone and adds those of new labels in every kind', () => {
    expect(profileChanges(['run\nOld', 'debug\nOld', 'run\nKept'], ['Kept', 'New'], ['run', 'debug'])).toEqual({
      stale: ['run\nOld', 'debug\nOld'],
      added: [
        { key: 'debug\nKept', label: 'Kept', kind: 'debug' },
        { key: 'run\nNew', label: 'New', kind: 'run' },
        { key: 'debug\nNew', label: 'New', kind: 'debug' },
      ],
    });
  });
});

describe('foreignItems (S14 criterion 8)', () => {
  interface Item {
    readonly folder: string;
    readonly children: readonly Item[];
  }
  const test = (folder: string): Item => ({ folder, children: [] });
  const file = (folder: string, tests: number): Item => ({ folder, children: Array.from({ length: tests }, () => test(folder)) });
  const split = (items: readonly Item[]) => foreignItems(items, (item) => item.folder === 'app', (item) => item.children);

  it('keeps the items of the folder and counts the tests of the others, a leaf as one test', () => {
    expect(split([file('app', 2), file('lib', 3), test('lib')])).toEqual({ kept: [file('app', 2)], foreignTests: 4 });
  });

  it('keeps nothing when every item is of another folder', () => {
    expect(split([file('lib', 1)])).toEqual({ kept: [], foreignTests: 1 });
  });
});

describe('readPresetFolder (S14 criteria 1, 2, 11; #634)', () => {
  const PRESET = '<component name="ProjectRunConfigurationManager"><configuration default="false" name="Unit" type="TestoRunConfiguration"><method v="2" /></configuration></component>';

  it('reads the presets and warns about a file that is no run configuration', () => {
    const read = readPresetFolder([{ relativePath: '.run/Unit.run.xml', text: PRESET }, { relativePath: '.run/Half.run.xml', text: '<component><configuration' }], CONTEXT);
    expect(read.presets.map((preset) => preset.name)).toEqual(['Unit']);
    expect(read.warnings.map((each) => each.relativePath)).toEqual(['.run/Half.run.xml']);
  });

  it('counts a file as found while it is broken or cannot be read for a moment, so its active preset stays active (criterion 11)', () => {
    const read = readPresetFolder(
      [{ relativePath: '.run/Half.run.xml', text: '<component><configuration' }, { relativePath: '.run/Locked.run.xml', text: undefined }, { relativePath: 'vendor/x/.run/V.run.xml', text: PRESET }],
      CONTEXT,
    );
    expect(read.presets).toEqual([]);
    expect(read.found).toEqual(['.run/Half.run.xml', '.run/Locked.run.xml']);
    const stored = { '/app': '.run/Half.run.xml' };
    expect(activeWithFiles(stored, new Map([['/app', read.found]]))).toBe(stored);
  });
});
