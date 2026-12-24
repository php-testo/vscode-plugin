import { readFileSync } from 'node:fs';
import * as path from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseCobertura } from '../../src/coverage/cobertura';
import { fileSummary, mergeReports, statementsOf } from '../../src/coverage/merge';
import type { ReportFile } from '../../src/coverage/model';
import { inScope, resolvePath } from '../../src/coverage/paths';

/** Reports of Testo 0.10.63 on Windows for the fixture workspace plus a `MathTest` that calls `sum`, at `C:/work/app`. */
const TESTO = path.join(__dirname, '..', 'fixtures', 'coverage', 'testo');

function read(name: string): string {
  return readFileSync(path.join(TESTO, name), 'utf8');
}

describe('real Testo Cobertura reports (criteria 8, 11, 12)', () => {
  it('without src: absolute names, of which only the files of the folder outside vendor/ are kept', () => {
    const files = parseCobertura(read('windows-nosrc/cobertura.xml'), 'c:/work/app');
    expect(files).toHaveLength(18);
    const kept = files.filter((file) => inScope(file.path, 'C:\\work\\app', 'c:/work/app'));
    expect(kept.map((file) => file.path)).toEqual(['c:/work/app/src/math.php', 'c:/work/app/tests/MathTest.php', 'c:/work/app/tests/functions.php']);
    expect(kept[0]?.lines).toEqual(new Map([[13, { executed: true }]]));
    expect([...(kept[2]?.lines.values() ?? [])]).toEqual([{ executed: false }, { executed: false }]);
  });

  it('with src: the name relative to the absolute source', () => {
    const files = parseCobertura(read('windows-src/cobertura.xml'), 'c:/elsewhere');
    expect(files.map((file) => file.path)).toEqual(['c:/work/app/src/math.php']);
  });
});

describe('resolvePath', () => {
  it('keeps the leading // of a UNC path, absolute or as the base', () => {
    expect(resolvePath('c:/work', '\\\\server\\share\\app\\src\\a.php')).toBe('//server/share/app/src/a.php');
    expect(resolvePath('\\\\wsl.localhost\\Ubuntu\\app', './src/../src/a.php')).toBe('//wsl.localhost/Ubuntu/app/src/a.php');
  });
});

describe('inScope (criteria 11, 12)', () => {
  it('keeps a file of a workspace folder on a UNC share', () => {
    const file = resolvePath('\\\\server\\share\\app', 'src/a.php');
    expect(inScope(file, '\\\\server\\share\\app', '\\\\server\\share\\app')).toBe(true);
  });

  it('keeps a file of the workspace folder, in any form of its path', () => {
    expect(inScope('c:/work/app/src/a.php', 'C:\\work\\app', 'C:\\work\\app')).toBe(true);
    expect(inScope('/work/app/src/a.php', '/work/app/', '/work/app')).toBe(true);
  });

  it('drops a file outside the folder, also one whose path only starts with the folder name', () => {
    expect(inScope('c:/work/other/a.php', 'c:/work/app', 'c:/work/app')).toBe(false);
    expect(inScope('c:/work/app2/a.php', 'c:/work/app', 'c:/work/app')).toBe(false);
  });

  it('drops a file under vendor/ of the working directory, and keeps another vendor folder', () => {
    expect(inScope('c:/work/app/vendor/x/a.php', 'c:/work/app', 'c:/work/app')).toBe(false);
    expect(inScope('c:/work/app/sub/vendor/x/a.php', 'c:/work/app', 'c:/work/app/sub')).toBe(false);
    expect(inScope('c:/work/app/vendor/x/a.php', 'c:/work/app', 'c:/work/app/sub')).toBe(true);
    expect(inScope('c:/work/app/src/vendor/a.php', 'c:/work/app', 'c:/work/app')).toBe(true);
  });
});

function report(file: string, lines: [number, boolean, [number, number]?][], extra: Partial<ReportFile> = {}): ReportFile {
  return {
    path: file,
    lines: new Map(
      lines.map(([number, executed, branches]) => [
        number,
        branches === undefined ? { executed } : { executed, branches: { covered: branches[0], total: branches[1] } },
      ]),
    ),
    ...extra,
  };
}

describe('mergeReports (criterion 13)', () => {
  it('takes the union of lines, a line executed when any report says so', () => {
    const [merged] = mergeReports([report('/a.php', [[1, true], [2, false]]), report('/a.php', [[2, true], [3, false]])]);
    expect(merged?.lines).toEqual(new Map([[1, { executed: true }], [2, { executed: true }], [3, { executed: false }]]));
  });

  it('takes the branches of the larger total, then of the larger covered count', () => {
    const [merged] = mergeReports([
      report('/a.php', [[1, true, [2, 2]], [2, true, [1, 2]], [3, true]]),
      report('/a.php', [[1, true, [1, 4]], [2, true, [2, 2]], [3, true, [0, 2]]]),
    ]);
    expect(merged?.lines.get(1)?.branches).toEqual({ covered: 1, total: 4 });
    expect(merged?.lines.get(2)?.branches).toEqual({ covered: 2, total: 2 });
    expect(merged?.lines.get(3)?.branches).toEqual({ covered: 0, total: 2 });
  });

  it('takes the larger totals and the union of covering tests', () => {
    const [merged] = mergeReports([
      report('/a.php', [[1, true]], { totals: 5, tests: new Map([[1, ['A::x']]]) }),
      report('/a.php', [[1, true]], { totals: 7, tests: new Map([[1, ['A::x', 'B::y']]]) }),
    ]);
    expect(merged?.totals).toBe(7);
    expect(merged?.tests).toEqual(new Map([[1, new Set(['A::x', 'B::y'])]]));
  });

  it('keeps files apart', () => {
    expect(mergeReports([report('/a.php', [[1, true]]), report('/b.php', [[1, false]])]).map((file) => file.path)).toEqual(['/a.php', '/b.php']);
  });
});

describe('fileSummary (criterion 14)', () => {
  it('counts statements from the lines and branches summed over the lines that have them', () => {
    const [merged] = mergeReports([report('/a.php', [[1, true, [3, 4]], [2, false], [3, true, [0, 2]]])]);
    expect(merged === undefined ? undefined : fileSummary(merged)).toEqual({
      statements: { covered: 2, total: 3 },
      branches: { covered: 3, total: 6 },
    });
  });

  it('has no branch count when no line has branches', () => {
    const [merged] = mergeReports([report('/a.php', [[1, true]])]);
    expect(merged === undefined ? undefined : fileSummary(merged)).toEqual({ statements: { covered: 1, total: 1 } });
  });

  it('counts the statements of a file only coverage-xml lists from its totals', () => {
    const [merged] = mergeReports([report('/a.php', [[1, true], [4, true]], { totals: 9 })]);
    expect(merged === undefined ? undefined : fileSummary(merged)).toEqual({ statements: { covered: 2, total: 9 } });
  });

  it('counts the merged lines of a file Cobertura also lists', () => {
    const [merged] = mergeReports([report('/a.php', [[1, true]], { totals: 9 }), report('/a.php', [[1, true], [2, false]])]);
    expect(merged === undefined ? undefined : fileSummary(merged)).toEqual({ statements: { covered: 1, total: 2 } });
  });
});

describe('statementsOf (criterion 15)', () => {
  it('gives each merged line, zero-based, with as many branches as its total and the covered number of them executed', () => {
    const [merged] = mergeReports([report('/a.php', [[3, true, [1, 3]], [1, false], [2, true]])]);
    expect(merged === undefined ? [] : statementsOf(merged)).toEqual([
      { line: 0, executed: false, branches: [] },
      { line: 1, executed: true, branches: [] },
      { line: 2, executed: true, branches: [true, false, false] },
    ]);
  });
});
