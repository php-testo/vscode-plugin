import { readFileSync } from 'node:fs';
import * as path from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import type { Parser } from 'web-tree-sitter';
import { callableLines, CoveringTestsByFile, lensesOf, lensTitle, pickEntries } from '../../src/coverage/coveringLens';
import { readDeclarations } from '../../src/discovery/declarations';
import { loadPhpParser } from '../../src/discovery/phpParser';

let parser: Parser;

beforeAll(async () => {
  parser = await loadPhpParser({
    runtimeDirectory: 'node_modules/web-tree-sitter',
    grammar: 'node_modules/tree-sitter-php/tree-sitter-php.wasm',
  });
});

const CALCULATOR = `<?php
namespace App;

final class Calculator
{
    public function add(int $a, int $b): int
    {
        return $a + $b;
    }

    public function sub(int $a, int $b): int
    {
        return $a - $b;
    }
}

function twice(int $a): int
{
    return $a * 2;
}
`;

describe('callableLines (criterion 19)', () => {
  it('gives each method and free function, zero-based from its name to the end of its body', () => {
    expect(callableLines(readDeclarations(CALCULATOR, parser))).toEqual([
      { line: 5, endLine: 8 },
      { line: 10, endLine: 13 },
      { line: 16, endLine: 19 },
    ]);
  });

  it('reads the fixture workspace function sum', () => {
    const source = readFileSync(path.join(__dirname, '..', 'fixtures', 'workspace', 'src', 'math.php'), 'utf8');
    expect(callableLines(readDeclarations(source, parser))).toEqual([{ line: 10, endLine: 13 }]);
  });
});

describe('lensesOf (criterion 19)', () => {
  const declarations = [
    { line: 5, endLine: 8 },
    { line: 10, endLine: 13 },
    { line: 16, endLine: 19 },
  ];

  it('puts a lens on each declaration whose one-based lines a test covers, with its tests once each', () => {
    const tests = new Map([
      [8, ['A', 'B']],
      [9, ['B']],
      [19, ['C']],
    ]);
    expect(lensesOf(declarations, tests)).toEqual([
      { line: 5, tests: ['A', 'B'] },
      { line: 16, tests: ['C'] },
    ]);
  });

  it('gives no lens for lines outside every declaration', () => {
    expect(lensesOf(declarations, new Map([[2, ['A']]]))).toEqual([]);
  });
});

describe('lensTitle and pickEntries (criteria 19, 20)', () => {
  it('counts one or several covering tests', () => {
    expect(lensTitle(1)).toBe('1 covering test');
    expect(lensTitle(3)).toBe('3 covering tests');
  });

  it('lists «Run all N tests» first, then one entry per test', () => {
    expect(pickEntries(['A', 'B'], (test) => `label ${test}`)).toEqual([
      { label: 'Run all 2 tests', run: ['A', 'B'] },
      { label: 'label A', open: 'A' },
      { label: 'label B', open: 'B' },
    ]);
  });
});

describe('CoveringTestsByFile (criterion 19)', () => {
  const lines = (test: string): Map<number, string[]> => new Map([[1, [test]]]);

  it('keeps for each file the data of the run that reported it last, also after a narrower rerun', () => {
    const store = new CoveringTestsByFile<string, string>();
    store.record('run1', 100, [
      { path: '/w/a.php', tests: lines('A1') },
      { path: '/w/b.php', tests: lines('B1') },
    ]);
    store.record('run2', 200, [{ path: '/w/a.php', tests: lines('A2') }]);
    expect(store.get('/w/a.php', 50)?.get(1)).toEqual(['A2']);
    expect(store.get('/w/b.php', 50)?.get(1)).toEqual(['B1']);
  });

  it('keeps the run that ended last, also when it started first', () => {
    const store = new CoveringTestsByFile<string, string>();
    store.record('later start, ended first', 200, [{ path: '/w/a.php', tests: lines('A2') }]);
    store.record('earlier start, ended last', 100, [{ path: '/w/a.php', tests: lines('A1') }]);
    expect(store.get('/w/a.php', 50)?.get(1)).toEqual(['A1']);
  });

  it('gives the data of a file last modified before its run started, or when the run started', () => {
    const store = new CoveringTestsByFile<string, string>();
    store.record('run1', 100, [{ path: '/w/a.php', tests: lines('A1') }]);
    expect(store.get('/w/a.php', 99)?.get(1)).toEqual(['A1']);
    expect(store.get('/w/a.php', 100)?.get(1)).toEqual(['A1']);
  });

  it('gives nothing for a file saved while its run was going or after it', () => {
    const store = new CoveringTestsByFile<string, string>();
    store.record('run1', 100, [{ path: '/w/a.php', tests: lines('A1') }]);
    expect(store.get('/w/a.php', 101)).toBeUndefined();
    expect(store.get('/w/a.php', undefined)).toBeUndefined();
  });

  it('drops the files of a disposed run, without going back to an older run', () => {
    const store = new CoveringTestsByFile<string, string>();
    store.record('run1', 100, [{ path: '/w/a.php', tests: lines('A1') }]);
    store.record('run2', 100, [{ path: '/w/a.php', tests: lines('A2') }]);
    store.forget('run1');
    expect(store.get('/w/a.php', 50)?.get(1)).toEqual(['A2']);
    store.forget('run2');
    expect(store.get('/w/a.php', 50)).toBeUndefined();
  });

  it('compares paths after normalizePath', () => {
    const store = new CoveringTestsByFile<string, string>();
    store.record('run1', 100, [{ path: 'C:\\w\\a.php', tests: lines('A1') }]);
    expect(store.get('c:/w/a.php', 50)?.get(1)).toEqual(['A1']);
  });
});
