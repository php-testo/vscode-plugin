import { readFileSync } from 'node:fs';
import * as path from 'node:path';
import { describe, expect, it } from 'vitest';
import { existsSync } from 'node:fs';
import { parseClover } from '../../src/coverage/clover';
import { parseCoverageXml } from '../../src/coverage/coverageXml';
import type { CoverageFiles } from '../../src/coverage/coverageRun';
import { parseCobertura } from '../../src/coverage/cobertura';
import type { ReportFile } from '../../src/coverage/model';

/** The IDEA plugin's trimmed Testo reports, `testData/coverage/`; expected values from its `CoverageParserTest.kt`. */
const IDEA = path.join(__dirname, '..', 'fixtures', 'coverage', 'idea');
const INTERCEPTOR = 'd:/git/testo/testo/plugin/data/src/Internal/DataProviderInterceptor.php';
const MULTIPLE_RESULT = 'd:/git/testo/testo/plugin/data/src/MultipleResult.php';
const DATA_CROSS = 'd:/git/testo/testo/plugin/data/src/DataCross.php';

function fileOf(files: readonly ReportFile[], filePath: string): ReportFile {
  const found = files.find((file) => file.path === filePath);
  if (found === undefined) {
    throw new Error(`no ${filePath} in ${files.map((file) => file.path).join(', ')}`);
  }
  return found;
}

describe('parseCobertura (criterion 8)', () => {
  const files = parseCobertura(readFileSync(path.join(IDEA, 'cobertura.xml'), 'utf8'), 'd:/elsewhere');

  it('resolves each filename against the absolute source', () => {
    expect(files.map((file) => file.path).sort()).toEqual([DATA_CROSS, INTERCEPTOR, MULTIPLE_RESULT].sort());
  });

  it('reads line hits', () => {
    const interceptor = fileOf(files, INTERCEPTOR);
    expect(interceptor.lines.get(40)).toEqual({ executed: true });
    expect(interceptor.lines.get(70)).toEqual({ executed: false });
    expect([...fileOf(files, MULTIPLE_RESULT).lines.values()]).toEqual([{ executed: true }, { executed: true }]);
    expect([...fileOf(files, DATA_CROSS).lines.values()]).toEqual([{ executed: false }, { executed: false }]);
  });

  it('reads the branches of branch lines from condition-coverage', () => {
    const interceptor = fileOf(files, INTERCEPTOR);
    expect(interceptor.lines.get(68)?.branches).toEqual({ covered: 3, total: 4 });
    expect(interceptor.lines.get(69)?.branches).toEqual({ covered: 1, total: 2 });
    expect(interceptor.lines.get(81)?.branches).toEqual({ covered: 2, total: 4 });
    expect(interceptor.lines.get(282)).toEqual({ executed: false, branches: { covered: 0, total: 4 } });
  });

  it('carries no totals and no covering tests', () => {
    expect(files.every((file) => file.totals === undefined && file.tests === undefined)).toBe(true);
  });

  // Testo with no `src`: `<source>.</source>`, names relative to the working directory, absolute for files outside it.
  it('resolves a relative source against the working directory and keeps absolute names', () => {
    const report = cobertura('.', [
      ['src/math.php', '<line number="5" hits="1"/>'],
      ['C:\\outside\\lib.php', '<line number="2" hits="0"/>'],
      ['/opt/lib/other.php', '<line number="3" hits="1"/>'],
    ]);
    expect(parseCobertura(report, 'D:\\work\\app').map((file) => file.path)).toEqual([
      'd:/work/app/src/math.php',
      'c:/outside/lib.php',
      '/opt/lib/other.php',
    ]);
    expect(parseCobertura(cobertura('sub/..', [['a.php', '']]), '/work/app').map((file) => file.path)).toEqual(['/work/app/a.php']);
  });

  it('takes only the lines of each class itself, and joins two classes of one file', () => {
    const report = cobertura('/w', [
      ['a.php', '<line number="1" hits="1"/>', '<methods><method name="m"><lines><line number="9" hits="1"/></lines></method></methods>'],
      ['a.php', '<line number="2" hits="0"/>'],
    ]);
    const [file] = parseCobertura(report, '/w');
    expect(file?.path).toBe('/w/a.php');
    expect([...(file?.lines.keys() ?? [])]).toEqual([1, 2]);
  });

  it('never fetches the DTD the DOCTYPE names, and decodes entities in names', () => {
    const report = cobertura('/w', [['a&amp;b.php', '<line number="1" hits="1"/>']]).replace(
      '<coverage',
      '<!DOCTYPE coverage SYSTEM "http://127.0.0.1:9/coverage-04.dtd">\n<coverage',
    );
    expect(parseCobertura(report, '/w').map((file) => file.path)).toEqual(['/w/a&b.php']);
  });

  it('throws on a broken report', () => {
    expect(() => parseCobertura('<coverage><sources>', '/w')).toThrow();
    expect(() => parseCobertura('not xml', '/w')).toThrow();
  });
});

describe('parseClover (criterion 9)', () => {
  const files = parseClover(readFileSync(path.join(IDEA, 'clover.xml'), 'utf8'), 'd:/elsewhere');
  const calculator = parseClover(readFileSync(path.join(IDEA, 'clover-branches.xml'), 'utf8'), 'd:/elsewhere');

  it('takes each file name, the driver\'s native path, as normalizePath gives it', () => {
    expect(files.map((file) => file.path).sort()).toEqual([DATA_CROSS, INTERCEPTOR, MULTIPLE_RESULT].sort());
  });

  it('reads a line as executed when its count is at least 1', () => {
    const interceptor = fileOf(files, INTERCEPTOR);
    expect(interceptor.lines.get(40)).toEqual({ executed: true });
    expect(interceptor.lines.get(70)).toEqual({ executed: false });
    expect([...fileOf(files, MULTIPLE_RESULT).lines.values()]).toEqual([{ executed: true }, { executed: true }]);
    expect([...fileOf(files, DATA_CROSS).lines.values()]).toEqual([{ executed: false }, { executed: false }]);
  });

  it('reads a cond line as truecount covered branches of truecount + falsecount, executed when truecount is at least 1', () => {
    const [file] = calculator;
    expect(file?.path).toBe('d:/git/testo/testo/src/Calculator.php');
    expect(file?.lines.get(10)).toEqual({ executed: true });
    expect(file?.lines.get(11)).toEqual({ executed: true, branches: { covered: 2, total: 2 } });
    expect(file?.lines.get(12)).toEqual({ executed: true, branches: { covered: 1, total: 2 } });
    expect(file?.lines.get(13)).toEqual({ executed: true, branches: { covered: 2, total: 4 } });
    expect(file?.lines.get(14)).toEqual({ executed: false, branches: { covered: 0, total: 2 } });
    expect(file?.lines.get(15)).toEqual({ executed: false });
  });

  it('carries no totals and no covering tests', () => {
    expect([...files, ...calculator].every((file) => file.totals === undefined && file.tests === undefined)).toBe(true);
  });

  it('resolves a relative file name against the working directory', () => {
    const report = '<coverage><project><file name="src/a.php"><line num="3" type="stmt" count="2"/></file></project></coverage>';
    expect(parseClover(report, 'D:\\work\\app').map((file) => file.path)).toEqual(['d:/work/app/src/a.php']);
  });

  it('throws on a broken report', () => {
    expect(() => parseClover('<coverage><project>', '/w')).toThrow();
  });
});

/** The fixture files as they are, and every source file present unless [missing] names it. */
function disk(missing: readonly string[] = []): CoverageFiles {
  return {
    modifiedAt: (file) => {
      if (missing.includes(file)) {
        return Promise.resolve(undefined);
      }
      return Promise.resolve(file.endsWith('.xml') && !existsSync(file) ? undefined : 1);
    },
    read: (file) => Promise.resolve(readFileSync(file, 'utf8')),
  };
}

describe('parseCoverageXml (criterion 10)', () => {
  const index = path.join(IDEA, 'coverage-xml', 'index.xml');
  const TEST = 'Tests\\Data\\Unit\\Internal\\DataProviderInterceptorTest::collectsResultsFromAllProviders';

  it('takes each file of index.xml as <project source>/<href without .xml>', async () => {
    const files = await parseCoverageXml(index, 'd:/elsewhere', disk());
    expect(files.map((file) => file.path).sort()).toEqual([DATA_CROSS, INTERCEPTOR, MULTIPLE_RESULT].sort());
  });

  it('reads only executed lines, each with its covering tests, and keeps a file with none', async () => {
    const files = await parseCoverageXml(index, 'd:/elsewhere', disk());
    const interceptor = fileOf(files, INTERCEPTOR);
    expect([...interceptor.lines.values()].every((line) => line.executed)).toBe(true);
    expect(interceptor.lines.get(70)).toBeUndefined();
    expect(interceptor.tests?.get(40)).toEqual([TEST]);
    expect(interceptor.tests?.get(70)).toBeUndefined();
    const multiple = fileOf(files, MULTIPLE_RESULT);
    expect([...multiple.lines.keys()]).toEqual([25, 30]);
    expect(multiple.tests?.get(25)).toEqual([TEST]);
    expect(multiple.tests?.get(30)).toEqual([TEST]);
    expect(fileOf(files, DATA_CROSS).lines.size).toBe(0);
  });

  it('reads each file\'s line totals', async () => {
    const files = await parseCoverageXml(index, 'd:/elsewhere', disk());
    expect(fileOf(files, INTERCEPTOR).totals).toBe(124);
    expect(fileOf(files, MULTIPLE_RESULT).totals).toBe(2);
    expect(fileOf(files, DATA_CROSS).totals).toBe(2);
  });

  it('skips an entry whose per-file XML or source file does not exist', async () => {
    const xml = path.join(IDEA, 'coverage-xml', 'plugin', 'data', 'src', 'DataCross.php.xml');
    expect((await parseCoverageXml(index, 'd:/elsewhere', disk([xml]))).map((file) => file.path)).not.toContain(DATA_CROSS);
    expect((await parseCoverageXml(index, 'd:/elsewhere', disk([MULTIPLE_RESULT]))).map((file) => file.path)).not.toContain(MULTIPLE_RESULT);
  });

  it('resolves a relative project source against the working directory', async () => {
    const files: CoverageFiles = {
      modifiedAt: () => Promise.resolve(1),
      read: (file) =>
        Promise.resolve(
          file.endsWith('index.xml')
            ? '<phpunit><project source="."><directory name="."><file name="m.php" href="src/m.php.xml"><totals><lines total="3"/></totals></file></directory></project></phpunit>'
            : '<phpunit><file name="m.php"><coverage><line nr="2"><covered by="T::t"/></line></coverage></file></phpunit>',
        ),
    };
    const [file] = await parseCoverageXml('/runs/1/p0/coverage-xml/index.xml', '/work/app', files);
    expect(file?.path).toBe('/work/app/src/m.php');
    expect(file?.totals).toBe(3);
    expect(file?.tests?.get(2)).toEqual(['T::t']);
  });

  // Testo 0.10 on the fixture workspace with MathTest.php, started from D:/…, no src in testo.php; the run path is C:/work/app.
  it('reads a real Testo report: the source file, its executed lines and the covering test', async () => {
    const files = await parseCoverageXml(path.join(__dirname, '..', 'fixtures', 'coverage', 'testo', 'coverage-xml', 'index.xml'), 'c:/work/app', disk());
    expect(files.map((file) => [file.path, [...file.lines.keys()], file.totals])).toEqual([
      ['c:/work/app/src/math.php', [13], 1],
      ['c:/work/app/tests/MathTest.php', [17, 18], 2],
    ]);
    expect(files[0]?.tests?.get(13)).toEqual(['Fixture\\Tests\\MathTest::sumsTwoNumbers']);
  });

  it('throws on a broken index', async () => {
    const files: CoverageFiles = { modifiedAt: () => Promise.resolve(1), read: () => Promise.resolve('<phpunit><project') };
    await expect(parseCoverageXml('/r/index.xml', '/w', files)).rejects.toThrow();
  });
});

/** A Cobertura report with one class per [classes] entry: its filename and the XML inside its `<lines>`. */
/** [methods] goes before the class's own `<lines>`, as Cobertura writers that list methods place it. */
function cobertura(source: string, classes: readonly (readonly [string, string, string?])[]): string {
  const body = classes
    .map(([filename, lines, methods]) => `<class name="c" filename="${filename}">${methods ?? ''}<lines>${lines}</lines></class>`)
    .join('');
  return `<?xml version="1.0"?><coverage><sources><source>${source}</source></sources><packages><package name="p"><classes>${body}</classes></package></packages></coverage>`;
}
