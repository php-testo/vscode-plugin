import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { changedFiles } from '../../../src/testo/infection/changed';

// Spec S9 criterion 17: a file is changed since the run when it is unsaved or its SHA-256 is not the recorded one.
// The digest of «<?php\n» was taken with `sha256sum`.
const PHP_OPEN_SHA = '00aba3928cd622ad67c0f81ecd5aa8699e07f8f4908c045fe34f6a2dc0067b37';

const temporary: string[] = [];

afterEach(() => {
  for (const dir of temporary.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

function file(content: string): string {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'testo-changed-'));
  temporary.push(dir);
  const local = path.join(dir, 'Calc.php');
  writeFileSync(local, content);
  return local;
}

describe('changedFiles (spec S9, criterion 17)', () => {
  it('names a file whose content no longer has the recorded digest, and not one that has it', () => {
    const same = file('<?php\n');
    const edited = file('<?php\necho 1;\n');
    const changed = changedFiles({
      localPaths: new Map([['/app/Same.php', same], ['/app/Edited.php', edited]]),
      fingerprints: new Map([['/app/Same.php', PHP_OPEN_SHA], ['/app/Edited.php', PHP_OPEN_SHA]]),
      unsaved: new Set(),
    });
    expect([...changed]).toEqual(['/app/Edited.php']);
  });

  it('names an unsaved file, and a file that is gone, but not one without a recorded digest', () => {
    const same = file('<?php\n');
    const unknown = file('<?php\necho 2;\n');
    const changed = changedFiles({
      localPaths: new Map([['/app/Same.php', same], ['/app/Gone.php', path.join(path.dirname(same), 'Gone.php')], ['/app/New.php', unknown]]),
      fingerprints: new Map([['/app/Same.php', PHP_OPEN_SHA], ['/app/Gone.php', PHP_OPEN_SHA]]),
      unsaved: new Set([same]),
    });
    expect([...changed].sort()).toEqual(['/app/Gone.php', '/app/Same.php']);
  });

  it('matches an unsaved document whatever the case of its drive letter (review finding 2 of 13652e0)', () => {
    const changed = changedFiles({
      localPaths: new Map([['D:\\app\\Calc.php', 'D:\\app\\Calc.php']]),
      fingerprints: new Map(),
      unsaved: new Set(['d:\\app\\Calc.php']),
    });
    expect([...changed]).toEqual(['D:\\app\\Calc.php']);
  });

  it('counts a file it may not read as changed when the run has its digest (review finding 1 of 13652e0)', () => {
    const changed = changedFiles({
      localPaths: new Map([['/app/Outside.php', undefined], ['/app/New.php', undefined]]),
      fingerprints: new Map([['/app/Outside.php', PHP_OPEN_SHA]]),
      unsaved: new Set(),
    });
    expect([...changed]).toEqual(['/app/Outside.php']);
  });
});
