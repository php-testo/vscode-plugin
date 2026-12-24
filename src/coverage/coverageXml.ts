import * as path from 'node:path';
import type { CoverageFiles } from './coverageRun';
import type { LineCoverage, ReportFile } from './model';
import { resolvePath } from './paths';
import { readXml } from './xml';

/** One `<file>` of `index.xml`: its per-file XML, its source file, and its executable line count. */
interface IndexEntry {
  readonly xml: string;
  readonly source: string;
  totals?: number;
}

/**
 * The files of a coverage-xml report read through its [index] (criterion 10): each `<file href>` is the source file
 * `<project source>/<href without .xml>`, a relative source resolved against [cwd]; each `<line nr>` of its per-file
 * XML is executed and lists its `<covered by>` tests; `<totals><lines total>` is its executable line count. Each source
 * file goes through [toHost] first, since a container names it in its own paths (S10 criterion 17). An entry whose
 * per-file XML or source file does not exist is skipped. Rejects when a document is not well formed.
 */
export async function parseCoverageXml(
  index: string,
  cwd: string,
  files: CoverageFiles,
  toHost: (file: string) => string = (file) => file,
): Promise<ReportFile[]> {
  const entries = readIndex(await files.read(index), path.dirname(index), cwd).map((entry) => ({ ...entry, source: toHost(entry.source) }));
  const found: ReportFile[] = [];
  for (const entry of entries) {
    if ((await files.modifiedAt(entry.xml)) === undefined || (await files.modifiedAt(entry.source)) === undefined) {
      continue;
    }
    const { lines, tests } = readFileXml(await files.read(entry.xml));
    found.push({ path: entry.source, lines, tests, ...(entry.totals === undefined ? {} : { totals: entry.totals }) });
  }
  return found;
}

function readIndex(xml: string, directory: string, cwd: string): IndexEntry[] {
  let source: string | undefined;
  const entries: IndexEntry[] = [];
  readXml(xml, {
    open({ name, attributes, parents }) {
      const href = attributes['href'];
      if (name === 'project') {
        source = attributes['source'];
      } else if (name === 'file' && href !== undefined) {
        entries.push({ xml: path.join(directory, href), source: resolvePath(resolvePath(cwd, source ?? '.'), href.replace(/\.xml$/, '')) });
      } else if (name === 'lines' && parents.at(-1) === 'totals' && parents.at(-2) === 'file') {
        const total = Number(attributes['total']);
        const entry = entries.at(-1);
        if (entry !== undefined && Number.isInteger(total) && total >= 0) {
          entry.totals = total;
        }
      }
    },
  });
  return entries;
}

/** The executed lines of one file's coverage-xml report and the tests that ran over each, each test once. */
export function readFileXml(xml: string): { lines: Map<number, LineCoverage>; tests: Map<number, string[]> } {
  const lines = new Map<number, LineCoverage>();
  const tests = new Map<number, string[]>();
  let line: number | undefined;
  readXml(xml, {
    open({ name, attributes, parents }) {
      if (name === 'line' && parents.at(-1) === 'coverage') {
        const number = Number(attributes['nr']);
        line = Number.isInteger(number) && number >= 1 ? number : undefined;
        if (line !== undefined) {
          lines.set(line, { executed: true });
        }
      } else if (name === 'covered' && parents.at(-1) === 'line' && line !== undefined && attributes['by'] !== undefined) {
        const covering = tests.get(line) ?? [];
        if (!covering.includes(attributes['by'])) {
          covering.push(attributes['by']);
        }
        tests.set(line, covering);
      }
    },
  });
  return { lines, tests };
}
