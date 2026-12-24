import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  HistoryIndex,
  historyLenses,
  keyIn,
  loadHistoryIndex,
  NO_RUN_WITH_TEST,
  nodeWithKey,
  RUNS_WITH_TEST,
  SHOW_HISTORY,
} from '../../src/testo/historyIndex';
import { RunFolders, type RunStart } from '../../src/testo/runFolders';

const METHOD = 'app/tests/MathTest.php::\\App\\MathTest::testSum';

describe('history index (S7 criteria 24, 26)', () => {
  const index = new HistoryIndex([
    { id: 'old', startedAt: 1, keys: [METHOD] },
    { id: 'new', startedAt: 3, keys: [`${METHOD}::extra`, 'app/tests/f.php::\\App\\twice'] },
    { id: 'mid', startedAt: 2, keys: [`${METHOD}@bench`] },
    { id: 'other', startedAt: 4, keys: [`${METHOD}Again`, 'lib/tests/MathTest.php::\\App\\MathTest::testSum'] },
  ]);

  it('finds the runs whose tests.txt lists the key, a key that starts with <key>::, or the key of one of its kinds, newest first', () => {
    expect(index.runsWith([METHOD])).toEqual(['new', 'mid', 'old']);
  });

  it('matches a key only at a :: or @ boundary of a recorded key', () => {
    const bounded = new HistoryIndex([{ id: 'r', startedAt: 1, keys: [`${METHOD}:1`, 'app/tests/a@b.php::\\A'] }]);

    expect(bounded.runsWith([METHOD])).toEqual([]);
    expect(bounded.runsWith(['app/tests/a'])).toEqual(['r']);
    expect(bounded.runsWith(['app/tests/a@b.php'])).toEqual(['r']);
    expect(bounded.runsWith(['app/tests/a@b'])).toEqual([]);
  });

  it('keeps two folders with the same relative path apart', () => {
    expect(index.runsWith(['lib/tests/MathTest.php::\\App\\MathTest::testSum'])).toEqual(['other']);
  });

  it('lists a run once when several keys of a line match it', () => {
    expect(index.runsWith([METHOD, 'app/tests/f.php::\\App\\twice'])).toEqual(['new', 'mid', 'old']);
  });

  it('puts one lens on each line whose tests some run lists, and none on the others', () => {
    const lenses = historyLenses(
      [
        { line: 4, keys: [METHOD] },
        { line: 9, keys: ['app/tests/MathTest.php::\\App\\MathTest::testNever'] },
        { line: 12, keys: ['app/tests/f.php::\\App\\twice'] },
        { line: 12, keys: ['app/tests/f.php::\\App\\twice', 'app/tests/g.php::\\App\\g'] },
      ],
      index,
    );

    expect(lenses).toEqual([
      { line: 4, keys: [METHOD] },
      { line: 12, keys: ['app/tests/f.php::\\App\\twice', 'app/tests/g.php::\\App\\g'] },
    ]);
  });

  it('words the lens, the pick list and its empty message as IDEA does (B:110-111)', () => {
    expect(SHOW_HISTORY).toBe('Show history');
    expect(RUNS_WITH_TEST).toBe('Runs with this test');
    expect(NO_RUN_WITH_TEST).toBe('No archived Testo run contains this test yet — run it to record one.');
  });
});

describe('keys of locations and panel nodes (S7 criteria 24, 26)', () => {
  const folders = [
    { name: 'app', path: 'D:\\work\\app' },
    { name: 'lib', path: 'D:\\work\\app\\lib' },
  ];

  it('keys a location in the innermost workspace folder that holds it', () => {
    expect(keyIn(folders, { path: 'd:/work/app/tests/MathTest.php', symbol: '\\App\\MathTest', member: 'testSum' })).toBe(METHOD);
    expect(keyIn(folders, { path: 'd:/work/app/lib/tests/MathTest.php', symbol: '\\App\\MathTest', member: 'testSum' })).toBe(
      'lib/tests/MathTest.php::\\App\\MathTest::testSum',
    );
  });

  it('keys no location outside every folder', () => {
    expect(keyIn(folders, { path: 'd:/elsewhere/MathTest.php', symbol: '\\App\\MathTest' })).toBeUndefined();
  });

  it('finds the first panel node of a key, a data set of it included', () => {
    const nodes = {
      '0:1': { locationHint: 'php_qn://D:/work/app/tests/MathTest.php::\\App\\MathTest' },
      '0:2': { locationHint: 'php_qn://D:/work/app/tests/MathTest.php::\\App\\MathTest::testSum:0:1' },
      '0:3': {},
    };

    expect(nodeWithKey(nodes, METHOD, folders)).toBe('0:2');
    expect(nodeWithKey(nodes, 'app/tests/MathTest.php::\\App\\MathTest::testOther', folders)).toBeUndefined();
  });
});

describe('loading the index from the run folders (S7 criteria 24, 25)', () => {
  let storage: string;
  let clock: number;
  let runFolders: RunFolders;
  const START: RunStart = { profile: 'run', folders: ['/w'], label: 'All tests', request: 'all', versions: { extension: '0.0.1' } };

  beforeEach(() => {
    storage = mkdtempSync(path.join(tmpdir(), 'testo-index-'));
    clock = 1_000;
    runFolders = new RunFolders(storage, () => clock);
  });

  afterEach(() => {
    rmSync(storage, { recursive: true, force: true });
  });

  function run(tests: string | undefined, complete = true): string {
    clock += 1_000;
    const started = runFolders.start(START);
    if (tests !== undefined) {
      writeFileSync(path.join(started.path, 'tests.txt'), tests);
    }
    if (complete) {
      runFolders.end(started.id, { processes: [], counts: {}, cancelled: false, reports: [] }, 10);
    }
    return started.id;
  }

  it('reads tests.txt of each listed run, leaving out discard and incomplete runs and runs with no tests', () => {
    const listed = run(`${METHOD}\n`);
    const discarded = run(`${METHOD}\n`);
    runFolders.setRetention(discarded, 'discard');
    run(`${METHOD}\n`, false);
    run(undefined);

    expect(loadHistoryIndex(runFolders.list()).runsWith([METHOD])).toEqual([listed]);
  });
});
