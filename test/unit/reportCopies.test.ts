import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { copyReports } from '../../src/testo/reportCopies';

let root: string;
let runFolder: string;

beforeEach(() => {
  root = mkdtempSync(path.join(tmpdir(), 'testo-copies-'));
  runFolder = path.join(root, 'runs', 'r1');
  mkdirSync(runFolder, { recursive: true });
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

function file(relative: string, text: string): string {
  const full = path.join(root, relative);
  mkdirSync(path.dirname(full), { recursive: true });
  writeFileSync(full, text);
  return full;
}

const report = (format: string, reportPath: string) => ({ format, path: reportPath, name: `${format} report`, folder: '/w' });

describe('copyReports (S7 criterion 5)', () => {
  it('copies a report outside the run folder into reports/, named after its format, and records the copy', () => {
    const junit = file('project/build/junit.xml', '<testsuites/>');

    const result = copyReports(runFolder, [report('junit', junit)]);

    expect(result).toEqual({ reports: [{ ...report('junit', junit), copy: 'reports/junit.xml' }] });
    expect(readFileSync(path.join(runFolder, 'reports', 'junit.xml'), 'utf8')).toBe('<testsuites/>');
  });

  it('leaves a report inside the run folder where it is and records its place there, so an imported run finds it', () => {
    const inside = file('runs/r1/p0/report.html', '<html>');

    expect(copyReports(runFolder, [report('html', inside)])).toEqual({ reports: [{ ...report('html', inside), copy: 'p0/report.html' }] });
    expect(readdirSync(runFolder)).toEqual(['p0']);
  });

  it('names a second copy of a format -2, a third -3', () => {
    const a = file('a/one.html', 'a');
    const b = file('b/two.html', 'b');
    const c = file('c/three.html', 'c');

    const { reports } = copyReports(runFolder, [report('html', a), report('html', b), report('html', c)]);

    expect(reports.map((each) => each.copy)).toEqual(['reports/html.html', 'reports/html-2.html', 'reports/html-3.html']);
    expect(readFileSync(path.join(runFolder, 'reports', 'html-3.html'), 'utf8')).toBe('c');
  });

  it('copies a directory-layout report (index.html beside assets/) with its folder', () => {
    const index = file('project/runtime/report/index.html', '<html>');
    file('project/runtime/report/assets/app.js', 'js');
    const other = file('elsewhere/index.html', 'lonely');

    const { reports } = copyReports(runFolder, [report('html', index), report('html', other)]);

    expect(reports.map((each) => each.copy)).toEqual(['reports/html/index.html', 'reports/html-2.html']);
    expect(readFileSync(path.join(runFolder, 'reports', 'html', 'assets', 'app.js'), 'utf8')).toBe('js');
    expect(readFileSync(path.join(runFolder, 'reports', 'html-2.html'), 'utf8')).toBe('lonely');
  });

  it('copies a coverage-xml report (index.xml with its per-file XMLs) with its folder', () => {
    const index = file('project/coverage-xml/index.xml', '<phpunit/>');
    file('project/coverage-xml/src/Calculator.php.xml', '<file/>');

    const { reports } = copyReports(runFolder, [report('coverage-xml', index)]);

    expect(reports.map((each) => each.copy)).toEqual(['reports/coverage-xml/index.xml']);
    expect(readFileSync(path.join(runFolder, 'reports', 'coverage-xml', 'src', 'Calculator.php.xml'), 'utf8')).toBe('<file/>');
  });

  it('keeps a report it cannot copy without a copy and says why', () => {
    const missing = path.join(root, 'gone', 'junit.xml');

    const result = copyReports(runFolder, [report('junit', missing)]);

    expect(result.reports).toEqual([report('junit', missing)]);
    expect(result.failure).toMatch(/^Cannot copy the Testo report .*junit\.xml into the run folder: /);
  });

  it('gives a format that is no file name a safe one', () => {
    const odd = file('x/out.txt', 'o');

    expect(copyReports(runFolder, [report('../a b', odd)]).reports[0]?.copy).toBe('reports/a-b.txt');
  });
});
