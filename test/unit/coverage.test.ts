import { readFileSync } from 'node:fs';
import * as path from 'node:path';
import { describe, expect, it } from 'vitest';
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

/** A Cobertura report with one class per [classes] entry: its filename and the XML inside its `<lines>`. */
/** [methods] goes before the class's own `<lines>`, as Cobertura writers that list methods place it. */
function cobertura(source: string, classes: readonly (readonly [string, string, string?])[]): string {
  const body = classes
    .map(([filename, lines, methods]) => `<class name="c" filename="${filename}">${methods ?? ''}<lines>${lines}</lines></class>`)
    .join('');
  return `<?xml version="1.0"?><coverage><sources><source>${source}</source></sources><packages><package name="p"><classes>${body}</classes></package></packages></coverage>`;
}
