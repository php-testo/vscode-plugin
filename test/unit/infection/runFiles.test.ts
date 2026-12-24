import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { isUnder, readRunFile, runFilePath } from '../../../src/testo/infection/runFiles';

// Review finding 1 of 13652e0: a path from an archived mutation.json is read or opened only when it is an absolute
// local path inside a workspace folder, and a read is capped.

describe('runFilePath', () => {
  const roots = ['D:\\git\\app', '/home/me/app'];

  it('accepts an absolute path inside a workspace folder, whatever the case of the drive letter', () => {
    expect(runFilePath('D:\\git\\app\\src\\Calc.php', roots)).toBe('d:/git/app/src/Calc.php');
    expect(runFilePath('d:/git/app/src/Calc.php', ['D:\\git\\app\\'])).toBe('d:/git/app/src/Calc.php');
    expect(runFilePath('/home/me/app/src/Calc.php', roots)).toBe('/home/me/app/src/Calc.php');
  });

  it('matches a Windows path inside a workspace folder whose case differs (Windows paths ignore case)', () => {
    expect(runFilePath('D:\\git\\app\\src\\Calc.php', ['D:\\Git\\App'])).toBe('d:/git/app/src/Calc.php');
    expect(runFilePath('D:\\GIT\\APP-old\\a.php', ['D:\\git\\app'])).toBeUndefined();
  });

  it('keeps the case of a POSIX path significant', () => {
    expect(runFilePath('/home/me/App/src/Calc.php', ['/home/me/app'])).toBeUndefined();
  });

  it('refuses a UNC path, a device path, a relative path and a path outside every workspace folder', () => {
    expect(runFilePath('\\\\host\\share\\a.php', roots)).toBeUndefined();
    expect(runFilePath('//host/share/a.php', ['//host/share'])).toBeUndefined();
    expect(runFilePath('\\\\?\\D:\\git\\app\\a.php', roots)).toBeUndefined();
    expect(runFilePath('src/Calc.php', roots)).toBeUndefined();
    expect(runFilePath('D:\\git\\other\\a.php', roots)).toBeUndefined();
    expect(runFilePath('D:\\git\\app-old\\a.php', roots)).toBeUndefined();
    expect(runFilePath('D:\\git\\app\\..\\other\\a.php', roots)).toBeUndefined();
    expect(runFilePath('/etc/passwd', roots)).toBeUndefined();
  });
});

// #564 (point 14 of the S9.4 review): IDEA resolves `canonicalFile` first, so a link inside a workspace folder that
// points outside it is not written through by Apply or Ignore. A directory junction needs no privilege on Windows.
describe('runFilePath through a symbolic link', () => {
  const temporary: string[] = [];

  afterEach(() => {
    for (const dir of temporary.splice(0)) {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  function layout(): { readonly workspace: string; readonly outside: string } {
    const root = mkdtempSync(path.join(os.tmpdir(), 'testo-run-links-'));
    temporary.push(root);
    const workspace = path.join(root, 'workspace');
    const outside = path.join(root, 'outside');
    mkdirSync(workspace);
    mkdirSync(outside);
    writeFileSync(path.join(outside, 'a.php'), '<?php\n');
    writeFileSync(path.join(workspace, 'b.php'), '<?php\n');
    symlinkSync(outside, path.join(workspace, 'link'), 'junction');
    return { workspace, outside };
  }

  it('refuses a file reached through a link that leaves the workspace folder, a missing one under it too', () => {
    const { workspace } = layout();
    expect(runFilePath(path.join(workspace, 'link', 'a.php'), [workspace])).toBeUndefined();
    expect(runFilePath(path.join(workspace, 'link', 'new.php'), [workspace])).toBeUndefined();
  });

  it('accepts a real file of the folder and a missing one', () => {
    const { workspace } = layout();
    expect(runFilePath(path.join(workspace, 'b.php'), [workspace])).toMatch(/\/workspace\/b\.php$/);
    expect(runFilePath(path.join(workspace, 'gone.php'), [workspace])).toBeDefined();
  });

  it('accepts a file of a workspace folder that is itself opened through a link', () => {
    const { workspace } = layout();
    const linkedRoot = path.join(path.dirname(workspace), 'linked-workspace');
    symlinkSync(workspace, linkedRoot, 'junction');
    expect(runFilePath(path.join(linkedRoot, 'b.php'), [linkedRoot])).toBeDefined();
  });
});

describe('readRunFile', () => {
  const temporary: string[] = [];

  afterEach(() => {
    for (const dir of temporary.splice(0)) {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  function dir(): string {
    const made = mkdtempSync(path.join(os.tmpdir(), 'testo-run-files-'));
    temporary.push(made);
    return made;
  }

  it('reads a regular file up to the cap, and nothing larger, missing or not a file', () => {
    const root = dir();
    writeFileSync(path.join(root, 'small.php'), '<?php\n');
    writeFileSync(path.join(root, 'large.php'), 'x'.repeat(11));
    mkdirSync(path.join(root, 'folder'));
    expect(readRunFile(path.join(root, 'small.php'), 10)?.toString('utf8')).toBe('<?php\n');
    expect(readRunFile(path.join(root, 'large.php'), 10)).toBeUndefined();
    expect(readRunFile(path.join(root, 'folder'), 10)).toBeUndefined();
    expect(readRunFile(path.join(root, 'missing.php'), 10)).toBeUndefined();
  });
});

// #556 point 1: a Testo run S7 deletes takes its mutation runs along: the shown one and the pins under it go.
describe('isUnder', () => {
  const run = path.join('/ws', '.testo', 'runs', '1700');

  it('holds a mutation run folder of the Testo run, and the run folder itself', () => {
    expect(isUnder(path.join(run, 'p0', 'mutations', '1701'), run)).toBe(true);
    expect(isUnder(run, run)).toBe(true);
  });

  it('does not hold a sibling run whose name starts the same, nor a folder above', () => {
    expect(isUnder(path.join('/ws', '.testo', 'runs', '17001', 'p0'), run)).toBe(false);
    expect(isUnder(path.join('/ws', '.testo'), run)).toBe(false);
  });
});
