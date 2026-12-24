import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { writeAtomically } from '../../src/testo/runFolderFiles';

const temporary: string[] = [];

afterEach(() => {
  for (const dir of temporary.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

function tempDir(): string {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'testo-atomic-'));
  temporary.push(dir);
  return dir;
}

describe('writeAtomically', () => {
  it('writes the JSON and leaves no temporary file', () => {
    const dir = tempDir();
    const file = path.join(dir, 'run.json');

    writeAtomically(file, { format: 1 });
    writeAtomically(file, { format: 2 });

    expect(JSON.parse(readFileSync(file, 'utf8'))).toEqual({ format: 2 });
    expect(readdirSync(dir)).toEqual(['run.json']);
  });

  it('writes beside a temporary name another writer left behind', () => {
    const dir = tempDir();
    const file = path.join(dir, 'run.json');
    mkdirSync(`${file}.tmp`);

    writeAtomically(file, { format: 1 });

    expect(JSON.parse(readFileSync(file, 'utf8'))).toEqual({ format: 1 });
  });

  it('throws and deletes its temporary file when the rename fails', () => {
    const dir = tempDir();
    const file = path.join(dir, 'run.json');
    mkdirSync(path.join(file, 'inside'), { recursive: true });

    expect(() => {
      writeAtomically(file, { format: 1 });
    }).toThrow();
    expect(readdirSync(dir)).toEqual(['run.json']);
  });
});
