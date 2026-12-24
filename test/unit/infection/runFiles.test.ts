import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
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
